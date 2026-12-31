import Module, {
	type ModuleEvents,
	User,
	type UserAvailable,
	type UserUnavailable,
	type UserPreviousValues,
	type UserFetchOptions,
	type StreamFetchOptions,
} from "../index.js";
import type { EventSub, Helix } from "twitch.ts";

export class UserManager extends Map<string, User> {
	getOrCreate<_User extends User = User>(user_id: string) {
		let user = this.get(user_id) as _User | undefined;
		if (user != null) return user;

		user = new User(user_id) as _User;
		this.set(user.id, user);
		return user;
	}

	getFirstByLogin(login: string) {
		for (const user of this.values()) if (user.login != null && user.login === login) return user;
		return undefined;
	}

	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after" | "first"> & { first: 1 }): Promise<UsersSearchResult>;
	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after">): Promise<UsersSearchResults>;
	async search(options: Omit<Helix.SearchChannels.RequestQueryParameters, "after">) {
		const result = await Module.authorization.searchChannels(options);
		if (!result.ok)
			return Module.fatalWithDisabling("Module was disabled", {causedBy: `Searching channels (query: ${options.query}) information failed`, args: result});

		return (options.first != null && options.first > 2) ? new UsersSearchResults().add(...result.data) : new UsersSearchResult(result.data[0]);
	}

	async fetch(options: UsersFetchOptions & { id?: undefined; login: string; }): Promise<User | undefined>;
	async fetch(options: UsersFetchOptions & { id: string; login?: undefined; }): Promise<User>;
	async fetch(options?: UsersFetchOptions): Promise<Map<string, User>>;
	async fetch(options?: UsersFetchOptions) {
		if (typeof options?.id === "string") {
			const id = options.id;
			if (!options.force) {
				const user = this.get(id);
				if (user?.isCached()) return user;
			}

			const result = await Module.authorization.getUsers({id});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting user information failed`, args: {id, ...result}});
			return this.setFromGetUsers(result.data[0]?.id ?? id, result.data);
		}
		if (typeof options?.login === "string") {
			const login = options.login;
			if (!options.force) {
				const user = this.getFirstByLogin(login);
				if (user?.isCached()) return user;
			}

			const result = await Module.authorization.getUsers({login});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting user information failed`, args: {login, ...result}});
			const id: string | undefined = result.data[0]?.id;
			return id != null ? this.setFromGetUsers(id, result.data) : undefined;
		}
		else {
			const [ids, logins] = (() => {
				const ids = [];
				if (options?.id != null)
					ids.push(...options.id);

				const logins = [];
				if (options?.login != null)
					logins.push(...options.login);

				if (ids.length < 1 && logins.length < 1)
					ids.push(...this.keys());
				return [ids, logins];
			})();
			const users = new Map<string, User>();
			if (ids.length < 1 && logins.length < 1) return users;

			if (!options?.force) {
				for (let i = 0; i < ids.length; i++) {
					const user = this.get(ids[i]);
					if (user?.isCached()) {
						users.set(user.id, user);
						ids.splice(i, 1);
						i--;
					}
				}

				for (let i = 0; i < logins.length; i++) {
					const user = this.getFirstByLogin(logins[i]);
					if (user?.isCached()) {
						users.set(user.id, user);
						logins.splice(i, 1);
						i--;
					}
				}
			}

			if (ids.length > 0 || logins.length > 0) {
				const result = await Module.authorization.getUsers({id: ids, login: logins});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting users information failed`, args: {ids: ids.length > 0 ? ids : undefined, logins: logins.length > 0 ? logins : undefined, ...result}});
				return this.setFromGetUsers(users, result.data);
			}
			return users;
		}
	}

	setFromGetUsers(userID: string, entries: Helix.GetUsers.User[]): User;
	setFromGetUsers(users: Map<string, User>, entries: Helix.GetUsers.User[]): Map<string, User>;
	setFromGetUsers(userID_or_users: string | Map<string, User>, entries: Helix.GetUsers.User[]) {
		const usersAvailable: ModuleEvents["usersAvailable"][0][0][] = [];
		const usersUnavailable: ModuleEvents["usersUnavailable"][0][0][] = [];
		const usersUpdate: ModuleEvents["usersUpdate"][0][0][] = [];

		const mappedEntries = Object.fromEntries(entries.map(e => [e.id, e]));
		const isMap = typeof userID_or_users !== "string";
		let ids = Object.keys(mappedEntries);
		if (isMap)
			ids.push(...userID_or_users.keys());
		else
			ids.push(userID_or_users);
		// deduplication
		ids = [...new Set(ids)];
		for (const id of ids) {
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
							usersAvailable.push([user as UserAvailable, Object.keys(previousValues).length > 0 ? previousValues : undefined]);
							emitted = true;
						}
					}

					if (!emitted && Object.keys(previousValues).length > 0) {
						usersUpdate.push([user, previousValues]);
						emitted = true;
					}
				}
				else {
					if (user.available !== false) {
						user.available = false;
						usersUnavailable.push(user as UserUnavailable);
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
						usersAvailable.push([user as UserAvailable, undefined]);
					}
				}
				else {
					if (user.available !== false) {
						user.available = false;
						usersUnavailable.push(user as UserUnavailable);
					}
				}
			}
			if (isMap) userID_or_users.set(entry.id, user);
		}

		if (usersAvailable.length > 0)
			Module.emit("usersAvailable", usersAvailable);
		if (usersUnavailable.length > 0)
			Module.emit("usersUnavailable", usersUnavailable);
		if (usersUpdate.length > 0)
			Module.emit("usersUpdate", usersUpdate);
		return isMap ? userID_or_users : this.getOrCreate(userID_or_users);
	}

	setFromChannelChatMessageEvent(event: EventSub.ChannelChatMessage.PayloadEvent) {
		const usersUpdate: ModuleEvents["usersUpdate"][0][0][] = [];
		for (const prefix of ["broadcaster", "source_broadcaster", "chatter"]) {
			const user_id: string | null = (event as any)[`${prefix}_user_id`];
			if (user_id == null) return;

			const previousValues: UserPreviousValues = {};
			const user_login: string = (event as any)[`${prefix}_user_login`];
			const user_name: string = (event as any)[`${prefix}_user_name`];

			const user = this.getOrCreate(user_id);
			if (user.isCached()) {
				if (user.login !== user_login) {
					previousValues["login"] = user.login;
					user.login = user_login;
				}
				if (user.name !== user_name) {
					previousValues["name"] = user.name;
					user.name = user_name;
				}

				if (Object.keys(previousValues).length > 0)
					usersUpdate.push([user, previousValues]);
			}
			else {
				user.login = user_login;
				user.name = user_name;
			}
		}
		const broadcaster = this.getOrCreate(event.broadcaster_user_id);
		broadcaster.login = event.broadcaster_user_login;
		broadcaster.name = event.broadcaster_user_name;

		if (event.source_broadcaster_user_id) {
			const source_broadcaster = this.getOrCreate(event.source_broadcaster_user_id);
			source_broadcaster.login = event.source_broadcaster_user_login!;
			source_broadcaster.name = event.source_broadcaster_user_name!;
		}

		const chatter = this.getOrCreate(event.chatter_user_id);
		chatter.login = event.chatter_user_login;
		chatter.name = event.chatter_user_name;

		if (usersUpdate.length > 0)
			Module.emit("usersUpdate", usersUpdate);
	}
}

/** key is user id */
export class UsersSearchResults extends Map<string, UsersSearchResult> {
	add(...data: Helix.SearchChannels.Channel[]) {
		for (const entry of data)
			this.set(entry.id, new UsersSearchResult(entry));
		return this;
	}

	async fetchUsers(options?: UserFetchOptions) {
		return Module.users.fetch({...options, id: Array.from(this.keys())});
	}

	async fetchStreams(options?: StreamFetchOptions) {
		return Module.streams.fetch({...options, userID: Array.from(this.keys())});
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

	async fetchUser(options?: UserFetchOptions) {
		return Module.users.fetch({...options, id: this.id});
	}

	async fetchStream(options?: StreamFetchOptions) {
		return Module.streams.fetch({...options, userID: this.id});
	}
}

export interface UsersFetchOptions {
	id?: string | string[];
	login?: string | string[];
	force?: true;
}