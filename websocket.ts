import Module, { type UserUnavailable } from "./index.js";
import TerminalCommandInit from "./terminal-commands/init.js";

import { createHash, getHashes } from "crypto";
import * as Twitch from "twitch.ts";

export default class WebSocket extends Twitch.EventSub.WebSocket {
	readonly subscriptions: Subscriptions = new Subscriptions();
	private readonly pendingSubscriptions = new Map<string, Promise<SubscriptionEnabled>>();
	private waitingForSessionWelcome = false;
	private sessionWelcomePromise: Promise<void> | undefined;
	private resolveSessionWelcome: (() => void) | undefined;
	private hasReceivedSessionWelcome = false;

	constructor(protocols?: string | string[] | undefined, options?: Twitch.EventSub.WebSocketOptions | undefined) {
		options ??= {};
		options.dont_open_on_start = true;
		super(protocols, options);

		this.on("session_welcome", (message, isReconnectedByTwitch) => this.onSessionWelcome(message, isReconnectedByTwitch));
		this.on("session_reconnect", () => this.waitingForSessionWelcome = true);
		this.on("close", () => this.waitingForSessionWelcome = true);
		this.on("revocation", message => this.onRevocation(message));

		// integration with managers
		this.on("channel.chat.message", message => Module.users.setFromEventSubData(
			[["broadcaster", "source_broadcaster", "chatter"], message.payload.event],
			[["user"], ...message.payload.event.message.fragments.filter(f => f.type === "mention").map(f => f.mention)],
			[["parent", "thread"], message.payload.event.reply],
		));
		this.on("channel.chat.notification", message => Module.users.setFromEventSubData(
			[["broadcaster", "source_broadcaster", "chatter", "gifter"], message.payload.event],
			[["user"], ...message.payload.event.message.fragments.filter(f => f.type === "mention").map(f => f.mention)],
			[["recipient"], (message.payload.event as any).sub_gift],
			[["gifter"], (message.payload.event as any).gift_paid_upgrade],
			[["gifter"], (message.payload.event as any).pay_it_forward],
			[["user"], (message.payload.event as any).raid],
			[["gifter"], (message.payload.event as any).shared_chat_gift_paid_upgrade],
			[["gifter"], (message.payload.event as any).shared_chat_pay_it_forward],
			[["user"], (message.payload.event as any).shared_chat_raid],
		));
		this.on("channel.shoutout.create", message => {
			Module.users.setFromEventSubData([["broadcaster", "to_broadcaster", "moderator"], message.payload.event]);
			Module.streams.setFromEventSubChannelShoutoutCreateData(message);
		});
		this.on("stream.offline", message => {
			Module.users.setFromEventSubData([["broadcaster"], message.payload.event]);
			Module.streams.setFromEventSubStreamOfflineData(message);
		});
		this.on("stream.online", message => {
			Module.users.setFromEventSubData([["broadcaster"], message.payload.event]);
			Module.streams.setFromEventSubStreamOnlineData(message);
		});
	}

	makeSubscription<RequestBody extends Twitch.EventSub.RequestBody>(event: (condition: RequestBody["condition"], transport: RequestBody["transport"]) => RequestBody, condition: RequestBody["condition"]) {
		return this.subscriptions.getOrCreate<RequestBody>(event, condition);
	}
	async subscribe<RequestBody extends Twitch.EventSub.RequestBody>(sub: Subscription<RequestBody>, force?: boolean): Promise<SubscriptionEnabled<RequestBody>> {
		if (!(force || !sub.isEnabled())) return sub;

		const pending = this.pendingSubscriptions.get(sub.internalID);
		if (pending != null)
			return pending as Promise<SubscriptionEnabled<RequestBody>>;

		const request = this.subscribeRequest(sub);
		this.pendingSubscriptions.set(sub.internalID, request as Promise<SubscriptionEnabled>);
		try {
			return await request;
		}
		finally {
			if (this.pendingSubscriptions.get(sub.internalID) === request)
				this.pendingSubscriptions.delete(sub.internalID);
		}
	}
	private async subscribeRequest<RequestBody extends Twitch.EventSub.RequestBody>(sub: Subscription<RequestBody>): Promise<SubscriptionEnabled<RequestBody>> {
		await this.openAndWaitForSessionWelcome();

		const result = await Module.authorization.createEventSubSubscription({data: sub.toJSON(this.session.id)});
		if (result.ok)
			return sub.departialize(result.data[0]);

		if (result.status === 409) {
			const match = result.message.match(/subscription already exists;.+id=([\w-]+)/);
			const existingID = match?.[1];
			if (existingID == null)
				return Module.fatalWithDisabling(`Subscribing to event ${sub.type} failed`, {causedBy: `Getting id from message returned ${existingID}`, args: {condition: sub.condition, ...result}});

			const resultDelete = await Module.authorization.deleteEventSubSubscription({id: existingID});
			if (!resultDelete.ok)
				return Module.fatalWithDisabling(`Subscribing to event ${sub.type} failed`, {causedBy: `Deleting previous subscription failed`, args: {condition: sub.condition, existingID,
					...Object.fromEntries(Object.entries(result).map(([k, v]) => [`${k} (from POST)`, v])),
					...Object.fromEntries(Object.entries(resultDelete).map(([k, v]) => [`${k} (from DELETE)`, v])),
				}});
			Module.log.verbose(`Unsubscribed from previous existent event ${sub.type}`, {args: {condition: sub.condition, existingID}});
			return this.subscribeRequest(sub);
		}

		return Module.fatalWithDisabling(`Subscribing to event ${sub.type} failed`, {args: {condition: sub.condition, ...result}});
	}
	async unsubscribe<RequestBody extends Twitch.EventSub.RequestBody>(sub: Subscription<RequestBody>) {
		if (!sub.isEnabled())
			return false;

		const result = await Module.authorization.deleteEventSubSubscription({id: sub.id});
		if (!result.ok) {
			if (result.status === 404)
				return false;
			else
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Unsubscribing from event ${sub.type} failed`, args: {condition: sub.condition, ...result}});
		}

		sub.partialize();
		this.close();
		return true;
	}
	/** @param force If `false`, subscribes only to not subscribed events yet, otherwise resubscribes to all events */
	async subscribeAll(ids?: string[], force?: boolean) {
		for (const id of ids ?? this.subscriptions.keys()) {
			const sub = this.subscriptions.get(id);
			if (sub == null || (sub.isEnabled() && !force)) continue;
			await this.subscribe(sub, force);
		}
	}
	async unsubscribeAll(ids?: string[]) {
		for (const id of ids ?? this.subscriptions.keys()) {
			const sub = this.subscriptions.get(id);
			if (sub == null) continue;
			await this.unsubscribe(sub);
		}
	}

	/** @returns Was opened? */
	async openAndWaitForSessionWelcome() {
		if (this.opened && !this.waitingForSessionWelcome) return false;
		if (this.sessionWelcomePromise == null) {
			this.sessionWelcomePromise = new Promise<void>(resolve => this.resolveSessionWelcome = resolve);
		}
		if (!this.opened) this.open();
		await this.sessionWelcomePromise;
		return true;
	}
	/**
	 * @param force If `false`, this will close a connection only if subscriptions are empty
	 * @returns Was closed?
	 */
	override close(force?: boolean) {
		if (this.opened && force || Array.from(this.subscriptions.values()).filter(s => s.isEnabled()).length < 1) {
			super.close();
			return true;
		}
		return false;
	}

	protected async onSessionWelcome(message: Twitch.EventSub.MessageWelcome, isReconnectedByTwitch: boolean) {
		const isFirstSession = !this.hasReceivedSessionWelcome;
		this.hasReceivedSessionWelcome = true;
		this.waitingForSessionWelcome = false;
		this.resolveSessionWelcome?.();
		this.resolveSessionWelcome = undefined;
		this.sessionWelcomePromise = undefined;
		const args: Record<string, any> = {};
		if (this.subscriptions.size > 0) {
			for (const sub of this.subscriptions.values()) {
				const type = `${sub.type}["<${Object.keys(sub.condition).join(">, <")}>"]`;
				args[type] ??= [];
				args[type].push(`${Object.values(sub.condition).join(", ")}`);
			}
			args.size = this.subscriptions.size;
			args.totalCost = this.subscriptions.getTotalCost();
		}
		if (isReconnectedByTwitch || !isFirstSession)
			Module.log.info("EventSub WS reconnected", {args});
		else
			Module.log.info("EventSub WS connected", {args});

		if (!isReconnectedByTwitch)
			await this.subscribeAll(undefined, !isFirstSession);
	}
	protected onRevocation(message: Twitch.EventSub.MessageRevocation) {
		if (message.payload.subscription.status === "authorization_revoked") {
			Module.authorization.refresh_token = "";
			Module.fatalWithDisabling(`Owner of access token has revoked the authorization, reauthorize app with "node index.js ${TerminalCommandInit.name}"`);
		}
		else if (message.payload.subscription.status === "user_removed") {
			this.onRevocationUserRemoved(message);
		}
		else if (message.payload.subscription.status === "version_removed")
			Module.fatalWithDisabling(`Event ${message.payload.subscription.type} with version ${message.payload.subscription.version} is no longer supported`);
	}
	protected onRevocationUserRemoved(message: Twitch.EventSub.MessageRevocation) {
		const user_ids: string[] = [];
		for (const [n, v] of Object.entries(message.payload.subscription.condition)) {
			if (n === "broadcaster_user_id" || n === "moderator_user_id" || n === "user_id")
				user_ids.push(v);
		}
		if (user_ids.length > 0) {
			Module.log.warn("The user in the condition object is no longer a Twitch user", {args: {...message.payload.subscription}});
			const notAvailableUsers: UserUnavailable[] = [];
			for (const id of user_ids) {
				const user = Module.users.get(id);
				if (user == null) continue;

				if (user.available !== false) {
					user.available = false;
					notAvailableUsers.push(user as UserUnavailable);
				}
			}
			if (notAvailableUsers.length > 0)
				Module.emit("usersUnavailable", notAvailableUsers);
		}

		for (const [id, data] of this.subscriptions) {
			if (data.type === message.payload.subscription.type && JSON.stringify(data.condition) === JSON.stringify(message.payload.subscription.condition)) {
				this.subscriptions.delete(id);
				this.close();
				break;
			}
		}
	}
}

export class Subscription<RequestBody extends Twitch.EventSub.RequestBody = Twitch.EventSub.RequestBody> {
	/** The subscription's type. See [Subscription Types](https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types#subscription-types). */
	type: RequestBody["type"];
	/** The version number that identifies this definition of the subscription's data. */
	version: RequestBody["version"];
	/** The subscription's parameter values. This is a JSON object whose contents are determined by the subscription type. */
	condition: RequestBody["condition"];
	partial = true;
	/** An ID that identifies the subscription. */
	id?: string;
	/** **Integer**. The amount that the subscription counts against your limit. [Learn More](https://dev.twitch.tv/docs/eventsub/manage-subscriptions/#subscription-limits) */
	cost?: number;
	/** The date and time (in RFC3339 format) of when the subscription was created. */
	createdAt?: string;
	/** Whether notifications are batched. Included only if **true**, which is the case for {@link Main.EventSub.DropEntitlementGrant | drop.entitlement.grant} subscriptions. */
	isBatchingEnabled?: true;

	internalID: string;

	isEnabled(): this is SubscriptionEnabled<RequestBody> {
		return !this.partial;
	}

	departialize(entry: Twitch.Helix.GetEventSubSubscriptions.Subscription) {
		this.partial = false;
		this.id = entry.id;
		this.cost = entry.cost;
		this.createdAt = entry.created_at;
		this.isBatchingEnabled = entry.is_batching_enabled;
		return this as SubscriptionEnabled<RequestBody>;
	}
	partialize() {
		this.partial = true;
		return this as Subscription<RequestBody>;
	}

	toJSON(sessionID: string) {
		return {
			type: this.type,
			version: this.version,
			condition: this.condition,
			transport: {method: "websocket", session_id: sessionID},
		} as RequestBody;
	}
}

export interface SubscriptionEnabled<RequestBody extends Twitch.EventSub.RequestBody = Twitch.EventSub.RequestBody> extends Subscription<RequestBody> {
	id: string;
	cost: number;
	createdAt: string;
}

/**
 * key is internal id
 * 
 * this is not id from twitch api, because with reopening websocket our subscriptions will have other ids
 */
export class Subscriptions extends Map<string, Subscription> {
	getTotalCost() {
		let totalCost = 0;
		for (const sub of this.values()) if (sub.isEnabled()) totalCost += sub.cost;
		return totalCost;
	}

	getOrCreate<RequestBody extends Twitch.EventSub.RequestBody>(event: (condition: RequestBody["condition"], transport: RequestBody["transport"]) => RequestBody, condition: RequestBody["condition"]) {
		const data = event(condition, {} as Twitch.EventSub.Transport);
		let sub = this.get(this.makeID(data.type, data.version, data.condition)) as Subscription<RequestBody> | undefined;
		if (sub != null) return sub;

		sub = new Subscription<RequestBody>();
		sub.type = data.type;
		sub.version = data.version;
		sub.condition = data.condition;
		sub.internalID = this.makeID(sub.type, sub.version, sub.condition);
		this.set(sub.internalID, sub);
		return sub;
	}

	constructor() {
		super();

		const algorithm = "md5";
		const supportedAlgorithms = getHashes();
		if (supportedAlgorithms.includes(algorithm))
			this.makeID = (type, version, condition) => createHash("md5").update(type).update(version).update(JSON.stringify(condition)).digest("hex");
		else {
			Module.log.warn(`Using fallback method to create event subscription internal ids`, {causedBy: `Cryptographic algorithm ${algorithm} is not supported on this device`, args: {supportedAlgorithms: supportedAlgorithms.join(", ")}});
			this.makeID = (type, version, condition) => `${type}${version}${JSON.stringify(condition)}`;
		}
	}

	makeID: (type: string, version: string, condition: object) => string;
}
