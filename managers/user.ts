import Module, {
	User,
	type UserAvailable,
	type UserUnavailable,
	type UserPreviousValues,
	type StreamsFetchOptions,
	Stream,
	type StreamEventsParameters,
	type StreamFetchOptions,
} from "../index.js";
import type { Helix } from "twitch.ts";

export class UserManager extends Map<string, User> {
	getOrCreate(user_id: string) {
		let user = this.get(user_id);
		if (user != null) return user;

		user = new User(user_id);
		this.set(user.id, user);
		return user;
	}

	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after" | "first"> & { first: 1 }): Promise<UsersSearchResult>;
	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after">): Promise<UsersSearchResults>;
	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after">) {
		const result = await Module.authorization.searchChannels(options);
		if (!result.ok)
			return Module.fatalWithDisabling("Module was disabled", {causedBy: `Searching channels (query: ${options.query}) information failed`, args: result});

		return (options.first != null && options.first > 2) ? new UsersSearchResults().add(...result.data) : new UsersSearchResult(result.data[0]);
	}

	async fetch(ids: string[], force?: boolean): Promise<Map<string, User>>;
	async fetch(id: string, force?: boolean): Promise<User>;
	async fetch(id_or_ids: string | string[], force?: boolean) {
		if (typeof id_or_ids === "string") {
			const id = id_or_ids;
			if (!force) {
				const user = this.get(id);
				if (user?.isCached()) return user;
			}

			const result = await Module.authorization.getUsers({id});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting user information failed`, args: {id, ...result}});
			return this.setFromGetUsersRequestData(result.data[0]?.id ?? id, result.data[0]);
		}
		else {
			const ids = id_or_ids;
			const users = new Map<string, User>();
			if (ids.length < 1) return users;

			if (!force) {
				for (let i = 0; i < ids.length; i++) {
					const user = this.get(ids[i]);
					if (user?.isCached()) {
						users.set(user.id, user);
						ids.splice(i, 1);
						i--;
					}
				}
			}

			if (ids.length > 0) {
				const result = await Module.authorization.getUsers({id: ids});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting users information failed`, args: {ids, ...result}});
				return this.setFromGetUsersRequest(users, result.data);
			}
			return users;
		}
	}

	setFromGetUsersRequestData(user_id: string, entry: Helix.GetUsers.User | undefined) {
		const user = this.getOrCreate(user_id);
		if (user.isCached()) {
			if (entry != null) {
				let emitted = false;
				const previousValues: UserPreviousValues = {};

				user.partial = false;
				user.id = entry.id;
				if (user.login !== entry.login) {
					previousValues["login"] = user.login;
					user.login = entry.login;
				}
				if (user.name !== entry.display_name) {
					previousValues["name"] = user.name;
					user.name = entry.display_name;
				}
				const newType = entry.type === "" ? undefined : entry.type;
				if (user.type !== newType) {
					previousValues["type"] = user.type;
					user.type = newType;
				}
				const newBroadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
				if (user.broadcasterType !== newBroadcasterType) {
					previousValues["broadcasterType"] = user.broadcasterType;
					user.broadcasterType = newBroadcasterType;
				}
				const newDescription = entry.description.length > 0 ? entry.description : undefined;
				if (user.description !== newDescription) {
					previousValues["description"] = user.description;
					user.description = newDescription;
				}
				if (user.profileImage !== entry.profile_image_url) {
					previousValues["profileImage"] = user.profileImage;
					user.profileImage = entry.profile_image_url;
				}
				const newOfflineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
				if (user.offlineImage !== newOfflineImage) {
					previousValues["offlineImage"] = user.offlineImage;
					user.offlineImage = newOfflineImage;
				}
				user.createdAt = entry.created_at;

				if (user.available !== true) {
					user.available = true;
					if (!emitted) {
						Module.emit("usersAvailable", [[user as UserAvailable, Object.keys(previousValues).length > 0 ? previousValues : undefined]]);
						emitted = true;
					}
				}

				if (!emitted && Object.keys(previousValues).length > 0) {
					Module.emit("usersUpdate", [[user as UserAvailable, previousValues]]);
					emitted = true;
				}
			}
			else {
				if (user.available !== false) {
					user.available = false;
					Module.emit("usersUnavailable", [user as UserUnavailable]);
				}
			}
		}
		else {
			if (entry != null) {
				user.partial = false;
				user.available = true;
				user.id = entry.id;
				user.login = entry.login;
				user.name = entry.display_name;
				user.type = entry.type === "" ? undefined : entry.type;
				user.broadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
				user.description = entry.description.length > 0 ? entry.description : undefined;
				user.profileImage = entry.profile_image_url;
				user.offlineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
				user.createdAt = entry.created_at;

				if (user.available !== true) {
					user.available = true;
					Module.emit("usersAvailable", [[user as UserAvailable, undefined]]);
				}
			}
			else {
				if (user.available !== false) {
					user.available = false;
					Module.emit("usersUnavailable", [user as UserUnavailable]);
				}
			}
		}
		return user;
	}

	setFromGetUsersRequest(users: Map<string, User>, entries: Helix.GetUsers.User[]) {
		const usersAvailable: [UserAvailable, UserPreviousValues][] = [];
		const usersUnavailable: UserUnavailable[] = [];
		const usersUpdate: [UserAvailable, UserPreviousValues][] = [];
		const mappedEntries = Object.fromEntries(entries.map(e => [e.id, e]));
		for (const id of [...users.keys(), ...Object.keys(mappedEntries)]) {
			const user = this.getOrCreate(id);
			const entry: Helix.GetUsers.User | undefined = mappedEntries[id];
			if (user.isCached()) {
				if (entry != null) {
					let emitted = false;
					const previousValues: UserPreviousValues = {};

					user.partial = false;
					user.id = entry.id;
					if (user.login !== entry.login) {
						previousValues["login"] = user.login;
						user.login = entry.login;
					}
					if (user.name !== entry.display_name) {
						previousValues["name"] = user.name;
						user.name = entry.display_name;
					}
					const newType = entry.type === "" ? undefined : entry.type;
					if (user.type !== newType) {
						previousValues["type"] = user.type;
						user.type = newType;
					}
					const newBroadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
					if (user.broadcasterType !== newBroadcasterType) {
						previousValues["broadcasterType"] = user.broadcasterType;
						user.broadcasterType = newBroadcasterType;
					}
					const newDescription = entry.description.length > 0 ? entry.description : undefined;
					if (user.description !== newDescription) {
						previousValues["description"] = user.description;
						user.description = newDescription;
					}
					if (user.profileImage !== entry.profile_image_url) {
						previousValues["profileImage"] = user.profileImage;
						user.profileImage = entry.profile_image_url;
					}
					const newOfflineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
					if (user.offlineImage !== newOfflineImage) {
						previousValues["offlineImage"] = user.offlineImage;
						user.offlineImage = newOfflineImage;
					}
					user.createdAt = entry.created_at;

					if (user.available !== true) {
						user.available = true;
						if (!emitted) {
							Module.emit("usersAvailable", [[user as UserAvailable, Object.keys(previousValues).length > 0 ? previousValues : undefined]]);
							emitted = true;
						}
					}

					if (!emitted && Object.keys(previousValues).length > 0) {
						Module.emit("usersUpdate", [[user as UserAvailable, previousValues]]);
						emitted = true;
					}
				}
				else {
					if (user.available !== false) {
						user.available = false;
						Module.emit("usersUnavailable", [user as UserUnavailable]);
					}
				}
			}
			else {
				if (entry != null) {
					user.partial = false;
					user.available = true;
					user.id = entry.id;
					user.login = entry.login;
					user.name = entry.display_name;
					user.type = entry.type === "" ? undefined : entry.type;
					user.broadcasterType = entry.broadcaster_type === "" ? undefined : entry.broadcaster_type;
					user.description = entry.description.length > 0 ? entry.description : undefined;
					user.profileImage = entry.profile_image_url;
					user.offlineImage = entry.offline_image_url.length > 0 ? entry.offline_image_url : undefined;
					user.createdAt = entry.created_at;

					if (user.available !== true) {
						user.available = true;
						Module.emit("usersAvailable", [[user as UserAvailable, undefined]]);
					}
				}
				else {
					if (user.available !== false) {
						user.available = false;
						Module.emit("usersUnavailable", [user as UserUnavailable]);
					}
				}
			}
			users.set(entry.id, user);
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

	async fetchStreams(options: Omit<StreamsFetchOptions, "userID"> & { returnEvents: true; }): Promise<[Map<string, Stream>, StreamEventsParameters]>;
	async fetchStreams(options?: Omit<StreamsFetchOptions, "userID"> & { returnEvents?: undefined; }): Promise<Map<string, Stream>>;
	async fetchStreams(options?: Omit<StreamsFetchOptions, "userID">) {
		return Module.streams.fetch({...options, userID: Array.from(this.keys())}) as Promise<Map<string, Stream> | [Map<string, Stream>, StreamEventsParameters]>;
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

	async fetchStream(options: StreamFetchOptions & { returnEvents: true; }): Promise<[Stream, StreamEventsParameters]>;
	async fetchStream(options?: StreamFetchOptions & { returnEvents?: undefined; }): Promise<Stream>;
	async fetchStream(options?: StreamFetchOptions) {
		return Module.streams.fetch({...options, userID: this.id}) as Promise<Stream | [Stream, StreamEventsParameters]>;
	}
}