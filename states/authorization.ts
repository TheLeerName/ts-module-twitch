import Module from "../index.js";
import * as Twitch from "twitch.ts";

export interface AuthorizationStateSave {
	refresh?: string;
	id?: string;
	secret?: string;
};

export class AuthorizationState {
	/** Will be not empty after validating */
	token = "";
	refresh_token = "";
	client_id = "";
	client_secret = "";
	/** Will be not empty after validating */
	user_id = "";
	/** Will be not empty after validating */
	login = "";

	async refresh(): Promise<void> {
		const result = await Module.apiTasks.queue(`refresh/${this.client_id}/${this.refresh_token}`, signal => Twitch.OAuth2.RefreshUserAccessToken.axiosRequest({
			client_id: this.client_id,
			client_secret: this.client_secret,
			refresh_token: this.refresh_token,
			config: {signal},
		}));
		if (!result.ok) {
			this.refresh_token = "";
			return Module.fatalWithDisabling(`Module was disabled`, {causedBy: "Refreshing token failed", args: result});
		}

		this.token = result.access_token;
		this.refresh_token = result.refresh_token;
		Module.data.save(true);
	}

	async validate(): Promise<void> {
		if (this.token.length < 1) {
			await this.refresh();
			return this.validate();
		}

		const result = await Module.apiTasks.queue(`validate/${this.token}`, signal => Twitch.OAuth2.ValidateAccessToken.axiosRequest({
			token: this.token,
			config: {signal},
		}));
		if (!result.ok) {
			await this.refresh();
			if (this.user_id.length < 1)
				return this.validate();
			return;
		}
		if (result.user_id == null || result.login == null) {
			this.refresh_token = "";
			return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Gotten token from validating is not user access token`, args: result});
		}
		if ((result.scopes ?? []).sort().join("") !== Module.scopes.sort().join("")) {
			this.refresh_token = "";
			return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Gotten token from validating has incorrect scopes`, args: result});
		}

		this.user_id = result.user_id;
		this.login = result.login;
	}

	async createEventSubSubscription(params: Omit<Twitch.Helix.CreateEventSubSubscription.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`eventsub/subscription/create/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.CreateEventSubSubscription.axiosRequest, {...params, config: {signal}}));
	}

	async deleteEventSubSubscription(params: Omit<Twitch.Helix.DeleteEventSubSubscription.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`eventsub/subscription/delete/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.DeleteEventSubSubscription.axiosRequest, {...params, config: {signal}}));
	}

	async getStreams(params: Omit<Twitch.Helix.GetStreams.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`streams/get/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.GetStreams.axiosRequest, {...params, config: {signal}}));
	}

	async searchChannels(params: Omit<Twitch.Helix.SearchChannels.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`channels/search/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.SearchChannels.axiosRequest, {...params, config: {signal}}));
	}

	async getUsers(params: Omit<Twitch.Helix.GetUsers.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`users/get/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.GetUsers.axiosRequest, {...params, config: {signal}}));
	}

	async getChannelFollowers(params: Omit<Twitch.Helix.GetChannelFollowers.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`channels/followers/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.GetChannelFollowers.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async getChannelInformation(params: Omit<Twitch.Helix.GetChannelInformation.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`channels/information/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.GetChannelInformation.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async banUser(params: Omit<Twitch.Helix.BanUser.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`moderation/bans/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.BanUser.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async deleteChatMessages(params: Omit<Twitch.Helix.DeleteChatMessages.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`moderation/chat/delete/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.DeleteChatMessages.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async searchCategories(params: Omit<Twitch.Helix.SearchCategories.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`categories/search/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.SearchCategories.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async modifyChannelInformation(params: Omit<Twitch.Helix.ModifyChannelInformation.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`channels/modify/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.ModifyChannelInformation.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async sendChatMessage(params: Omit<Twitch.Helix.SendChatMessage.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`chat/send/${JSON.stringify(params)}`, signal => this.request(Twitch.Helix.SendChatMessage.axiosRequest, {...params, config: {...params.config, signal}}));
	}

	async getVideos(params: Omit<Twitch.Helix.GetVideos.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`videos/get/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.GetVideos.axiosRequest, {...params, config: {signal}}));
	}

	async sendShoutout(params: Omit<Twitch.Helix.SendShoutout.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`shoutout/send/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.SendShoutout.axiosRequest, {...params, config: {signal}}));
	}

	async addModerator(params: Omit<Twitch.Helix.AddModerator.RequestParameters, "client_id" | "token">) {
		return Module.apiTasks.queue(`moderator/add/${JSON.stringify(params)})}`, signal => this.request(Twitch.Helix.AddModerator.axiosRequest, {...params, config: {signal}}));
	}

	async request<Parameters extends Twitch.RequestParameters = Twitch.RequestParameters, Response extends Twitch.Data | Twitch.Error = Twitch.Data | Twitch.Error>(func: (params: Parameters) => Promise<Response>, params: Omit<Parameters, "client_id" | "token">): Promise<Response> {
		const result = await func({
			client_id: this.client_id,
			token: this.token,
			...params,
		} as any);
		if (result.status === 401) {
			await this.refresh();
			return this.request(func, params);
		}
		if (result.status === 429) {
			let delay = 2500;
			const ratelimitResetString = result.headers["ratelimit-reset"];
			if (ratelimitResetString != null)
				delay += parseInt(ratelimitResetString) * 1000 - Date.now();
			await new Promise<void>(resolve => setTimeout(resolve, delay));
			return this.request(func, params);
		}

		// forward paginating
		if (result.ok) {
			const data = (result as any).data;
			const pagination = (result as any).data?.pagination;
			const isCursor = typeof pagination === "object"
			const cursor = isCursor ? pagination.cursor : pagination;

			if (Array.isArray(data) && data.length > 0 && typeof cursor === "string") {
				const nextPage = await this.request(func, {...params, after: cursor});

				if (nextPage.ok) {
					if (isCursor) {
						(result as any).data.pagination ??= {};
						(result as any).data.pagination.cursor = cursor;
					}
					else
						(result as any).data.pagination = cursor;
					result.headers = nextPage.headers;

					const nextData = (nextPage as any).data;
					if (nextData.length > 0) data.push(...nextData);
				}
			}
		}
		return result;
	}

	fromJSON(json: AuthorizationStateSave) {
		if (json != null) {
			if (json.refresh != null)
				this.refresh_token = json.refresh;
			if (json.id != null)
				this.client_id = json.id;
			if (json.secret != null)
				this.client_secret = json.secret;
		}
		return this;
	}

	toJSON(): AuthorizationStateSave {
		return {
			refresh: this.refresh_token.length > 0 ? this.refresh_token : undefined,
			id: this.client_id.length > 0 ? this.client_id : undefined,
			secret: this.client_secret.length > 0 ? this.client_secret : undefined,
		};
	}
}
