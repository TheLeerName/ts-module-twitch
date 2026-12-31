import * as Core from "../../index.js";
import WebSocket from "./websocket.js";
import { AuthorizationState } from "./states/authorization.js";
import { StreamManager } from "./managers/stream.js";
import { UserManager } from "./managers/user.js";
import { VODManager } from "./managers/vod.js";
import type { User, UserAvailable, UserUnavailable, UserPreviousValues } from "./states/user.js";
import type { Stream, StreamLiveFields, StreamOfflineFields, StreamPreviousValues } from "./states/stream.js";
import type { VODAvailable, VODUnavailable, VODPreviousValues } from "./states/vod.js";
import TerminalCommandInit from "./terminal-commands/init.js";

import * as Twitch from "twitch.ts";
import * as rax from "retry-axios";
import { EventEmitter } from "node:events";

export interface ModuleEvents {
	/** Put all your needed scopes here! */
	beforeFirstTokenValidation: [twitch: Module];
	afterFirstTokenValidation: [twitch: Module];
	usersAvailable: [users: [UserAvailable, UserPreviousValues | undefined][]];
	usersUpdate: [users: [User, UserPreviousValues][]];
	usersUnavailable: [user: UserUnavailable[]];
	streamsLive: [streams: [Stream & StreamLiveFields, StreamPreviousValues | undefined][]];
	streamsOffline: [streams: (Stream & StreamOfflineFields)[]];
	streamsUpdate: [streams: [Stream, StreamPreviousValues][]];
	vodsAvailable: [vods: [VODAvailable, VODPreviousValues | undefined][]];
	vodsUnavailable: [vods: VODUnavailable[]];
	vodsUpdate: [vods: [VODAvailable, VODPreviousValues][]];
}

export class Module extends EventEmitter implements Core.IModule {
	readonly name = "twitch" as const;
	readonly data!: Data;
	readonly core!: Core.Core;
	readonly log!: Core.ModuleLogFunctions;
	readonly authorization!: AuthorizationState;
	readonly users!: UserManager;
	readonly streams!: StreamManager;
	readonly vods!: VODManager;
	readonly apiTasks!: Core.TaskController;

	readonly redirect_url = new URL("http://localhost:44026");
	readonly ws: WebSocket = new WebSocket();

	readonly scopes: string[] = [];
	addScopes(...scopes: string[]) {
		for (const scope of scopes) if (!this.scopes.includes(scope)) this.scopes.push(scope);
		return this;
	}

	constructor() {
		super();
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
			users: new UserManager(),
			streams: new StreamManager(),
			vods: new VODManager(),
			apiTasks: new Core.TaskController({timeout: 10000, parallel: true, maxConcurrent: 5}),
		});
		this.data.initialize();
	}

	async initialize() {
		if (this.data == null)
			await this.load();
		if (this.data.disabled)
			throw new Error("Module was disabled, check logs");

		await this.data.checkRequiredFields();
		this.emit("beforeFirstTokenValidation", this);
		await this.authorization.validate();
		this.emit("afterFirstTokenValidation", this);
	}

	isDisabled() {
		return this.data.disabled;
	}

	async fatalWithDisabling(msg: any, options?: Parameters<typeof this.log.fatal>[1]): Promise<never> {
		this.data.disabled = true;
		return this.log.fatal(msg, options);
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

	getVODSavingTime(broadcasterType: Twitch.Helix.GetUsers.User["broadcaster_type"]): number {
		switch(broadcasterType) {
			case "partner":   return 5184000000; // 60 days in ms
			case "affiliate": return 1209600000; // 14 days in ms
			default:          return 604800000;  // 7 days in ms
		}
	}

	protected mults: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
	/** converts from ISO 8601 format to milliseconds, doesnt support months and greater */
	iso8601ToDecimalTime(duration: string): number {
		var seconds = 0;
		while(true) {
			const part = parseInt(duration);
			duration = duration.substring(`${part}`.length);
			if (!isNaN(part)) seconds += part * (this.mults[duration.charAt(0)] ?? 1);
			else return seconds * 1000;
			duration = duration.substring(1);
		}
	}

	override once<Event extends keyof ModuleEvents>(event: Event, listener: (...args: ModuleEvents[Event]) => void) {
		return super.once(event as any, listener);
	}
	override prependOnceListener<Event extends keyof ModuleEvents>(event: Event, listener: (...args: ModuleEvents[Event]) => void) {
		return super.prependOnceListener(event as any, listener);
	}
	override on<Event extends keyof ModuleEvents>(event: Event, listener: (...args: ModuleEvents[Event]) => void) {
		return super.on(event as any, listener);
	}
	override prependListener<Event extends keyof ModuleEvents>(event: Event, listener: (...args: ModuleEvents[Event]) => void) {
		return super.prependListener(event as any, listener);
	}
	override off<Event extends keyof ModuleEvents>(event: Event, listener: (...args: ModuleEvents[Event]) => void) {
		return super.off(event as any, listener);
	}
	override emit<Event extends keyof ModuleEvents>(event: Event, ...args: ModuleEvents[Event]) {
		return super.emit(event as any, ...args);
	}
}

export class Data extends Core.BaseData {
	/** Module will disable itself on next app start, when fatal error will occur */
	disabled = false;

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

	async checkRequiredFields() {
		if (this.module.authorization.refresh_token.length < 1)
			return this.module.fatalWithDisabling(`Saved data is malformed, please initialize module with "node index.js ${TerminalCommandInit.name}"`, {causedBy: `authorization.refresh is expected as non-empty string`});
		if (this.module.authorization.client_id.length < 1)
			return this.module.fatalWithDisabling(`Saved data is malformed, please initialize module with "node index.js ${TerminalCommandInit.name}"`, {causedBy: `authorization.id is expected as non-empty string`});
		if (this.module.authorization.client_secret.length < 1)
			return this.module.fatalWithDisabling(`Saved data is malformed, please initialize module with "node index.js ${TerminalCommandInit.name}"`, {causedBy: `authorization.secret is expected as non-empty string`});
	}
}

export default new Module();

export * from "./managers/stream.js";
export * from "./managers/user.js";
export * from "./managers/vod.js";
export * from "./states/authorization.js";
export * from "./states/stream.js";
export * from "./states/user.js";
export * from "./states/vod.js";
export * from "./websocket.js";
