import Module from "../index.js";
import { UserState, type UserStateAvailableFields, type UserStateUnavailableFields } from "../states/user.js";
import { Helix } from "twitch.ts";

export type UserStatePreviousValues = Pick<UserState, "login" | "name" | "type" | "broadcasterType" | "description" | "profileImage" | "offlineImage">;

export class UserStateManager/*<_ChannelState extends ChannelState = ChannelState>*/ extends Map<string, UserState> {
	getOrCreate(user_id: string) {
		let state = this.get(user_id);
		if (state != null) return state;

		state = new UserState(user_id)/* as _ChannelState*/;
		this.set(state.id, state);
		return state;
	}

	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after" | "first"> & { first: 1 }): Promise<UsersSearchResult>;
	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after">): Promise<UsersSearchResults>;
	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after">) {
		const result = await Module.authorization.request(Helix.SearchChannels.axiosRequest, options);
		if (!result.ok)
			return Module.fatalWithDisabling("Module was disabled", {causedBy: `Searching channels (query: ${options.query}) information failed`, args: result});

		return (options.first != null && options.first > 2) ? new UsersSearchResults().add(...result.data) : new UsersSearchResult(result.data[0]);
	}

	async fetch(ids: string[], force?: boolean): Promise<Map<string, UserState & (UserStateAvailableFields | UserStateUnavailableFields)>>;
	async fetch(id: string, force?: boolean): Promise<UserState & (UserStateAvailableFields | UserStateUnavailableFields)>;
	async fetch(id_or_ids: string | string[], force?: boolean) {
		if (typeof id_or_ids === "string") {
			const id = id_or_ids;
			if (!force) {
				const user = this.get(id);
				if (user != null && user.isCached()) return user;
			}

			const result = await Module.authorization.request(Helix.GetUsers.axiosRequest, {id});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting user information failed`, args: {id, ...result}});
			return this.setFromGetUsersRequestData(result.data[0]?.id ?? id, result.data[0]);
		}
		else {
			const ids = id_or_ids;
			const users = new Map<string, UserState & (UserStateAvailableFields | UserStateUnavailableFields)>();
			if (ids.length > 0) {
				if (!force) {
					for (let i = 0; i < ids.length; i++) {
						const user = this.get(ids[i]);
						if (user != null && user.isCached()) {
							users.set(user.id, user as UserState & (UserStateAvailableFields | UserStateUnavailableFields));
							ids.splice(i, 1);
							i--;
						}
					}
				}

				const result = await Module.authorization.request(Helix.GetUsers.axiosRequest, {id: ids});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting users information failed`, args: {ids, ...result}});
				this.setFromGetUsersRequest(result.data, users);
			}
			return users;
		}
	}

	setFromGetUsersRequestData(user_id: string, entry: Helix.GetUsers.User | undefined) {
		const state = this.getOrCreate(user_id);
		if (state.isCached()) {
			const previousValues: UserStatePreviousValues = {};

			if (entry != null) {
				state.partial = false;
				state.id = entry.id;
				if (state.login !== entry.login) {
					previousValues["login"] = state.login;
					state.login = entry.login;
				}
				if (state.name !== entry.display_name) {
					previousValues["name"] = state.name;
					state.name = entry.display_name;
				}
				const newType = entry.type === "" ? undefined : entry.type;
				if (state.type !== newType) {
					previousValues["type"] = state.type;
					state.type = newType;
				}
				const newBroadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
				if (state.broadcasterType !== newBroadcasterType) {
					previousValues["broadcasterType"] = state.broadcasterType;
					state.broadcasterType = newBroadcasterType;
				}
				const newDescription = entry.description.length > 0 ? entry.description : undefined;
				if (state.description !== newDescription) {
					previousValues["description"] = state.description;
					state.description = newDescription;
				}
				if (state.profileImage !== entry.profile_image_url) {
					previousValues["profileImage"] = state.profileImage;
					state.profileImage = entry.profile_image_url;
				}
				const newOfflineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
				if (state.offlineImage !== newOfflineImage) {
					previousValues["offlineImage"] = state.offlineImage;
					state.offlineImage = newOfflineImage;
				}
				state.createdAt = entry.created_at;

				if (state.available !== true) {
					state.available = true;
					Module.emit("usersAvailable", [state as UserState & UserStateAvailableFields]);
				}
			}
			else {
				if (state.available !== false) {
					state.available = false;
					Module.emit("usersUnavailable", [state as UserState & UserStateUnavailableFields]);
				}
			}

			if (Object.keys(previousValues).length > 0)
				Module.emit("usersUpdate", [[state as UserState & UserStateAvailableFields, previousValues]]);
		}
		else {
			if (entry != null) {
				state.partial = false;
				state.available = true;
				state.id = entry.id;
				state.login = entry.login;
				state.name = entry.display_name;
				state.type = entry.type === "" ? undefined : entry.type;
				state.broadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
				state.description = entry.description.length > 0 ? entry.description : undefined;
				state.profileImage = entry.profile_image_url;
				state.offlineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
				state.createdAt = entry.created_at;

				if (state.available !== true) {
					state.available = true;
					Module.emit("usersAvailable", [state as UserState & UserStateAvailableFields]);
				}
			}
			else {
				if (state.available !== false) {
					state.available = false;
					Module.emit("usersUnavailable", [state as UserState & UserStateUnavailableFields]);
				}
			}
		}
		return state;
	}
	setFromGetUsersRequest(entries: Helix.GetUsers.User[], users?: Map<string, UserState & (UserStateAvailableFields | UserStateUnavailableFields)>) {
		users ??= new Map();
		const usersAvailable: (UserState & UserStateAvailableFields)[] = [];
		const usersUnavailable: (UserState & UserStateUnavailableFields)[] = [];
		const usersUpdate: [(UserState & UserStateAvailableFields), UserStatePreviousValues][] = [];
		for (const entry of entries) {
			const state = this.getOrCreate(entry.id);
			if (state.isCached()) {
				const previousValues: UserStatePreviousValues = {};

				if (entry != null) {
					state.partial = false;
					state.id = entry.id;
					if (state.login !== entry.login) {
						previousValues["login"] = state.login;
						state.login = entry.login;
					}
					if (state.name !== entry.display_name) {
						previousValues["name"] = state.name;
						state.name = entry.display_name;
					}
					const newType = entry.type === "" ? undefined : entry.type;
					if (state.type !== newType) {
						previousValues["type"] = state.type;
						state.type = newType;
					}
					const newBroadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
					if (state.broadcasterType !== newBroadcasterType) {
						previousValues["broadcasterType"] = state.broadcasterType;
						state.broadcasterType = newBroadcasterType;
					}
					const newDescription = entry.description.length > 0 ? entry.description : undefined;
					if (state.description !== newDescription) {
						previousValues["description"] = state.description;
						state.description = newDescription;
					}
					if (state.profileImage !== entry.profile_image_url) {
						previousValues["profileImage"] = state.profileImage;
						state.profileImage = entry.profile_image_url;
					}
					const newOfflineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
					if (state.offlineImage !== newOfflineImage) {
						previousValues["offlineImage"] = state.offlineImage;
						state.offlineImage = newOfflineImage;
					}
					state.createdAt = entry.created_at;

					if (state.available !== true) {
						state.available = true;
						Module.emit("usersAvailable", [state as UserState & UserStateAvailableFields]);
					}
				}
				else {
					if (state.available !== false) {
						state.available = false;
						Module.emit("usersUnavailable", [state as UserState & UserStateUnavailableFields]);
					}
				}

				if (Object.keys(previousValues).length > 0)
					Module.emit("usersUpdate", [[state as UserState & UserStateAvailableFields, previousValues]]);
			}
			else {
				if (entry != null) {
					state.partial = false;
					state.available = true;
					state.id = entry.id;
					state.login = entry.login;
					state.name = entry.display_name;
					state.type = entry.type === "" ? undefined : entry.type;
					state.broadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
					state.description = entry.description.length > 0 ? entry.description : undefined;
					state.profileImage = entry.profile_image_url;
					state.offlineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
					state.createdAt = entry.created_at;

					if (state.available !== true) {
						state.available = true;
						Module.emit("usersAvailable", [state as UserState & UserStateAvailableFields]);
					}
				}
				else {
					if (state.available !== false) {
						state.available = false;
						Module.emit("usersUnavailable", [state as UserState & UserStateUnavailableFields]);
					}
				}
			}
		}

		if (usersAvailable.length > 0)
			Module.emit("usersAvailable", usersAvailable);
		if (usersUnavailable.length > 0)
			Module.emit("usersUnavailable", usersUnavailable);
		if (usersUpdate.length > 0)
			Module.emit("usersUpdate", usersUpdate);
		return users;
	}
}

/** key is user id */
export class UsersSearchResults extends Map<string, UsersSearchResult> {
	add(...data: Helix.SearchChannels.Channel[]) {
		for (const entry of data)
			this.set(entry.id, new UsersSearchResult(entry));
		return this;
	}

	async fetchUsers() {
		return Module.users.fetch(Array.from(this.keys()));
	}
	async fetchStreams() {
		return Module.streams.fetch(Array.from(this.keys()));
	}
}

export class UsersSearchResult {
	/** A Boolean value that determines whether the broadcaster is streaming live. Is **true** if the broadcaster is streaming live; otherwise, **false**. */
	live: boolean;
	/** An ID that uniquely identifies the channel (this is the broadcaster’s ID). */
	id: string;
	/** The broadcaster’s login name. */
	login: string;
	/** The broadcaster’s display name. */
	name: string;
	/** The ID of the game that the broadcaster is playing or last played. */
	gameID?: string;
	/** The name of the game that the broadcaster is playing or last played. */
	gameName?: string;
	/** The stream’s title. */
	title?: string;
	/** The tags applied to the channel. */
	tags: string[];
	/** The UTC date and time (in RFC3339 format) of when the broadcaster started streaming. */
	startedAt?: string;
	/** The ISO 639-1 two-letter language code of the language used by the broadcaster. For example, `en` for English. If the broadcaster uses a language not in the list of [supported stream languages](https://help.twitch.tv/s/article/languages-on-twitch#streamlang), the value is `other`. */
	language: string;
	/** A URL to a broadcaster’s profile image. */
	profileImage: string;

	constructor(entry: Helix.SearchChannels.Channel) {
		this.live = entry.is_live;
		this.id = entry.id;
		this.login = entry.broadcaster_login;
		this.name = entry.display_name;
		this.gameID = entry.game_id.length > 0 ? entry.game_id : undefined;
		this.gameName = entry.game_name.length > 0 ? entry.game_name : undefined;
		this.title = entry.title.length > 0 ? entry.title : undefined;
		this.tags = entry.tags;
		this.startedAt = entry.started_at.length > 0 ? entry.started_at : undefined;
		this.language = entry.broadcaster_language;
		this.profileImage = entry.thumbnail_url;
	}

	async fetchUser() {
		return Module.users.fetch(this.id);
	}

	async fetchStream() {
		return Module.streams.fetch(this.id);
	}
}