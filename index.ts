import * as Core from "../../index.js";
import WebSocket from "./websocket.js";
import { AuthorizationState } from "./states/authorization.js";
import { StreamStateManager, type StreamStatePreviousValues } from "./managers/stream.js";
import { UserStateManager, type UserStatePreviousValues } from "./managers/user.js";
import type { UserState,  UserStateAvailableFields, UserStateUnavailableFields } from "./states/user.js";
import type { StreamState, StreamStateLiveFields, StreamStateOfflineFields } from "./states/stream.js";
import TerminalCommandInit from "./terminal-commands/init.js";

import * as Twitch from "twitch.ts";
import * as rax from "retry-axios";
import { EventEmitter } from "node:events";

export interface ModuleEvents {
	/** Put all your needed scopes here! */
	beforeFirstTokenValidation: (twitch: Module) => void;
	afterFirstTokenValidation: (twitch: Module) => void;
	disabled: () => void;
	usersAvailable: (users: (UserState & UserStateAvailableFields)[]) => void;
	usersUnavailable: (user: (UserState & UserStateUnavailableFields)[]) => void;
	usersUpdate: (users: [(UserState & UserStateAvailableFields), UserStatePreviousValues][]) => void;
	streamsLive: (streams: (StreamState & StreamStateLiveFields)[]) => void;
	streamsOffline: (streams: (StreamState & StreamStateOfflineFields)[]) => void;
	streamsUpdate: (streams: [StreamState & StreamStateLiveFields, StreamStatePreviousValues][]) => void;
}

export class Module extends EventEmitter implements Core.IModule {
	readonly name = "twitch" as const;
	readonly data!: Data;
	readonly core!: Core.Core;
	readonly log!: Core.ModuleLogFunctions;
	readonly authorization!: AuthorizationState;
	readonly users!: UserStateManager;
	readonly streams!: StreamStateManager;

	readonly redirect_url = new URL("http://localhost:44026");
	readonly ws: WebSocket = new WebSocket();

	readonly scopes: string[] = [];
	addScopes(...scopes: string[]) {
		for (const scope of scopes) if (!this.scopes.includes(scope)) this.scopes.push(scope);
		return this;
	}

	constructor() {
		super();
		//throw new Error("nope.");

		TerminalCommandInit;
	}

	async load() {
		// init retry-axios
		(Twitch.axiosInstance.defaults as any).raxConfig = {
			backoffType: 'exponential',
			maxRetryDelay: 5000,
			retry: Number.MAX_VALUE,
		};
		rax.attach(Twitch.axiosInstance as any);

		Core.default.modules.setReadonlyFields(this, {
			data: new Data(this),
			core: Core.default,
			log: Core.default.log.makeFunctions(this.name),
			authorization: new AuthorizationState(),
			users: new UserStateManager(),
			streams: new StreamStateManager(),
		});
		this.data.initialize();
	}

	async initialize() {
		await this.load();
		if (this.data.disabled)
			throw new Error("Module was disabled, check logs");

		await this.data.checkRequiredFields();
		this.emit("beforeFirstTokenValidation", this);
		await this.authorization.validate();
		this.emit("afterFirstTokenValidation", this);

		/*const result = await this.users.search({query: "bratishkinoff", first: 5});
		await this.streams.fetch(result.map(u => u.id));
		for (const user of result) {
			console.log(`  ${JSON.stringify({...user, ...user.stream})}`);
		}*/
	}

	isDisabled() {
		return this.data.disabled;
	}

	async fatalWithDisabling(msg: any, options?: Parameters<typeof this.log.fatal>[1]): Promise<never> {
		this.data.disabled = true;
		await this.data.save(true);
		this.log.fatal(msg, options);
		return undefined as never;
	}

	fatalWithDisablingSync(msg: any, options?: Parameters<typeof this.log.fatal>[1]): never {
		this.data.disabled = true;
		this.data.save(true).then(() => this.log.fatal(msg, options));
		return undefined as never;
	}

	translateToRU_gameName(gameName: string): string {
		switch(gameName) {
			case "": return "Без категории";
			case "Just Chatting": return "Общение";
			case "Games + Demos": return "Игры и Демо";
			case "Politics": return "Политика";
			case "Art": return "Искусство";
			case "Music": return "Музыка";
			case "DJs": return "Диджеи";
			case "Talk Shows & Podcasts": return "Ток-шоу и подкасты";
			case "Special Events": return "Мероприятия";
			case "Animals, Aquariums, and Zoos": return "Животные, аквариумы и зоопарки";
			default: return gameName;
		}
	}

	getVODSavingTime(broadcasterType?: Twitch.Helix.GetUsers.User["broadcaster_type"]): number {
		switch(broadcasterType) {
			case "partner":   return 5184000000; // 60 days in ms
			case "affiliate": return 1209600000; // 14 days in ms
			default:          return 604800000;  // 7 days in ms
		}
	}

	override once<EventName extends keyof ModuleEvents>(eventName: EventName, listener: ModuleEvents[EventName]) {
		return super.once(eventName, listener);
	}
	override prependOnceListener<EventName extends keyof ModuleEvents>(eventName: EventName, listener: ModuleEvents[EventName]) {
		return super.prependOnceListener(eventName, listener);
	}
	override on<EventName extends keyof ModuleEvents>(eventName: EventName, listener: ModuleEvents[EventName]) {
		return super.on(eventName, listener);
	}
	override prependListener<EventName extends keyof ModuleEvents>(eventName: EventName, listener: ModuleEvents[EventName]) {
		return super.prependListener(eventName, listener);
	}
	override off<EventName extends keyof ModuleEvents>(eventName: EventName, listener: ModuleEvents[EventName]) {
		return super.off(eventName, listener);
	}
	override emit<EventName extends keyof ModuleEvents>(eventName: EventName, ...args: Parameters<ModuleEvents[EventName]>) {
		return super.emit(eventName, ...args);
	}
}

export class Data extends Core.BaseData {
	/** Module will disable itself on next app start, when fatal error will occure */
	disabled = false;
	/** If this `true`, next call of {@link save()} will save data */
	needsSave = false;

	declare protected module: Module;

	initialize() {
		const json = this.getSavedFields();
		this.needsSave = true;

		this.needsSave = !this.registerFieldMap(json, "authorization",
			savedValue => this.module.authorization.fromJSON(savedValue),
			() => this.module.authorization.toJSON(),
		);
		this.needsSave = !this.registerFieldBoolean(json, "disabled");

		this.save();
		return this;
	}

	async save(force?: boolean) {
		if (force || this.needsSave) {
			await super.save();
			this.needsSave = false;
		}
	}

	async checkRequiredFields() {
		if (this.module.authorization.refresh_token.length < 1)
			return this.module.fatalWithDisabling(`Saved data is malformed, please initialize module with "node index.js ${TerminalCommandInit.name}"`, {error: `authorization.refresh is expected as non-empty string`});
		if (this.module.authorization.client_id.length < 1)
			return this.module.fatalWithDisabling(`Saved data is malformed, please initialize module with "node index.js ${TerminalCommandInit.name}"`, {error: `authorization.id is expected as non-empty string`});
		if (this.module.authorization.client_secret.length < 1)
			return this.module.fatalWithDisabling(`Saved data is malformed, please initialize module with "node index.js ${TerminalCommandInit.name}"`, {error: `authorization.secret is expected as non-empty string`});
	}
}

export default new Module();

//export * from "../twitch-notifications/managers/user.js";
export * from "./managers/stream.js";
export * from "./managers/user.js";
export * from "./states/authorization.js";
export * from "./states/stream.js";
export * from "./states/user.js";
//export * from "./states/channel.js";