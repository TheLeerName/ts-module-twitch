import Module from "./index.js";
import TerminalCommandInit from "./terminal-commands/init.js";

import * as Twitch from "twitch.ts";

export type RequestBody = Twitch.EventSub.RequestBody & { transport: Twitch.EventSub.TransportWebSocket; };

export default class WebSocket extends Twitch.EventSub.WebSocket {
	readonly subscriptions: [string, Twitch.EventSub.RequestBody][] = [];
	total_cost = 0;

	constructor(protocols?: string | string[] | undefined, options?: Twitch.EventSub.WebSocketOptions | undefined) {
		options ??= {};
		options.dont_open_on_start = true;
		super(protocols, options);

		this.on("session_welcome", async(message, isReconnectedByTwitch) => {
			if (!isReconnectedByTwitch) {
				for (const entry of this.subscriptions) {
					const result = await Module.authorization.request(Twitch.Helix.CreateEventSubSubscription.axiosRequest, {data: entry[1]});
					if (!result.ok)
						return Module.fatalWithDisabling(`Subscribing to event ${entry[1].type} failed`, {args: {condition: entry[1].condition}});

					this.total_cost = result.total_cost;
					entry[0] = result.data[0].id;
				}
			}
		});
		this.on("revocation", message => {
			if (message.payload.subscription.status === "authorization_revoked") {
				Module.authorization.refresh_token = "";
				Module.fatalWithDisablingSync(`Owner of access token has revoked the authorization, reauthorize app with "node index.js ${TerminalCommandInit.name}"`);
			}
			else if (message.payload.subscription.status === "user_removed") {
				const user_ids: string[] = [];
				for (const [n, v] of Object.entries(message.payload.subscription.condition)) {
					if (n === "broadcaster_user_id" || n === "moderator_user_id" || n === "user_id")
						user_ids.push(v);
				}
				Module.users.fetch(user_ids).then(users => {
					// TODO: check if one of fields of condition must be equals to user_id of token, if yes do fatalWithDisablingSync with it
					Module.log.warn("The user in the condition object is no longer a Twitch user", {args: {...message.payload.subscription}});
					this.open();
				});
				this.close();
			}
			else if (message.payload.subscription.status === "version_removed")
				Module.fatalWithDisablingSync(`${message.payload.subscription.type} with version ${message.payload.subscription.version} is no longer supported`);
		});
	}

	makeEvent<Condition extends {} = {}>(event: (condition: Condition, transport: Twitch.EventSub.Transport) => Twitch.EventSub.RequestBody, condition: Condition) {
		return event(condition, {method: "websocket", session_id: this.session.id}) as RequestBody;
	}

	async subscribeToEvent(data: RequestBody) {
		if (!this.opened) {
			this.open();
			await new Promise<void>(resolve => this.once("session_welcome", message => resolve()));
		}

		data.transport.session_id = this.session.id;
		const result = await Module.authorization.request(Twitch.Helix.CreateEventSubSubscription.axiosRequest, {data});
		if (!result.ok)
			return Module.fatalWithDisabling(`Subscribing to event ${data.type} failed`, {args: {condition: data.condition}});

		this.total_cost = result.total_cost;
		this.open();
		return this.subscriptions.push([result.data[0].id, data]) - 1;
	}

	async unsubscribeFromEvent(index: number): Promise<Twitch.Response<{}, Twitch.ResponseBodyError>> {
		if (this.subscriptions[index] == null)
			return {ok: false, status: 404, message: "not found", headers: {}};
		const [id, data] = this.subscriptions[index];

		const result = await Module.authorization.request(Twitch.Helix.DeleteEventSubSubscription.axiosRequest, {id});
		if (!result.ok)
			return Module.fatalWithDisabling(`Unsubscribing from event ${data.type} failed`, {args: {condition: data.condition}});

		this.subscriptions.splice(index, 1);
		if (this.subscriptions.length < 1 && this.opened)
			this.close();
		return result;
	}
}