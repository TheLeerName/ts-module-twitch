import Module from "../index.js";
import { Helix } from "twitch.ts";

export type UserType = Exclude<Helix.GetUsers.User["type"], ""> | undefined;
export type BroadcasterType = Exclude<Helix.GetUsers.User["broadcaster_type"], ""> | undefined;

export class UserState {
	partial = true;
	available = false;
	/** An ID that identifies the user. */
	id: string;
	/** The user’s login name. */
	login?: string;
	/** The user’s display name. */
	name?: string;
	/**
	 * The type of user. Possible values are:
	 * - `admin` — Twitch administrator
	 * - `global_mod`
	 * - `staff` — Twitch staff
	 * - `undefined` — Normal user
	 */
	type?: UserType;
	/**
	 * The type of broadcaster. Possible values are:
	 * - `affiliate` — An affiliate broadcaster affiliate broadcaster
	 * - `partner` — A partner broadcaster partner broadcaster
	 * - `undefined` — A normal broadcaster
	 */
	broadcasterType?: BroadcasterType;
	/** The user’s description of their channel. */
	description?: string;
	/** A URL to the user’s profile image. */
	profileImage?: string;
	/** A URL to the user’s offline image. */
	offlineImage?: string;
	/** The UTC date and time that the user’s account was created. The timestamp is in RFC3339 format. */
	createdAt?: string;

	get stream() {
		return Module.streams.getOrCreate(this.id);
	}
	get manager() {
		return Module.users;
	}

	constructor(id: string) {
		this.id = id;
	}

	isCached(): this is this & UserStateCachedFields {
		return !this.partial;
	}
	isAvailable(): this is this & UserStateAvailableFields {
		return !this.partial && this.available;
	}
	isUnavailable(): this is this & UserStateUnavailableFields {
		return !this.available;
	}

	async fetch() {
		await this.manager.fetch(this.id);
		return this as this & (UserStateAvailableFields | UserStateUnavailableFields);
	}

	setFromGetUsersRequestData(entry?: Helix.GetUsers.User) {
		this.manager.setFromGetUsersRequestData(this.id, entry);
		return this;
	}
}

export interface UserStateCachedFields {
	partial: false;
	login: string;
	name: string;
	profileImage: string;
	createdAt: string;
}

export interface UserStateAvailableFields extends UserStateCachedFields {
	available: true;
}

export interface UserStateUnavailableFields {
	available: false;
}