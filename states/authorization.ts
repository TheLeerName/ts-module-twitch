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
		const result = await Twitch.OAuth2.RefreshUserAccessToken.axiosRequest({
			client_id: this.client_id,
			client_secret: this.client_secret,
			refresh_token: this.refresh_token,
		});
		if (!result.ok) {
			this.refresh_token = "";
			return Module.fatalWithDisabling(`Module was disabled`, {causedBy: "Refreshing token failed", ...result});
		}

		this.token = result.access_token;
		this.refresh_token = result.refresh_token;
		await Module.data.save(true);
	}

	async validate(): Promise<void> {
		const result = await Twitch.OAuth2.ValidateAccessToken.axiosRequest({
			token: this.token,
		});
		if (!result.ok) {
			await this.refresh();
			if (this.user_id.length === 0)
				await this.validate();
			return;
		}
		if (result.user_id == null || result.login == null) {
			this.refresh_token = "";
			return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Gotten token from validating is not user access token`});
		}
		if ((result.scopes ?? []).sort().join("") !== Module.scopes.sort().join("")) {
			this.refresh_token = "";
			return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Gotten token from validating has incorrect scopes`});
		}

		this.user_id = result.user_id;
		this.login = result.login;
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