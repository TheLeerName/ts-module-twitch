import Module from "../index.js";
import type { Helix } from "twitch.ts";

export class User implements Partial<Pick<Helix.GetUsers.User, "id" | "login" | "description">> {
	partial = true;
	available = false;
	id: string;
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

	isCached(): this is UserCached {
		return !this.partial;
	}
	isAvailable(): this is UserAvailable {
		return !this.partial && this.available;
	}
	isUnavailable(): this is UserUnavailable {
		return !this.available;
	}

	getVODSavingTime(): number {
		switch(this.broadcasterType) {
			case "partner":   return 5184000000; // 60 days in ms
			case "affiliate": return 1209600000; // 14 days in ms
			default:          return 604800000;  // 7 days in ms
		}
	}

	async fetch() {
		await this.manager.fetch(this.id);
		return this;
	}

	setFromGetUsersRequestData(entry?: Helix.GetUsers.User) {
		this.manager.setFromGetUsersRequestData(this.id, entry);
		return this;
	}
}

export interface UserCached extends User {
	partial: false;
	login: string;
	name: string;
	profileImage: string;
	createdAt: string;
}

export interface UserAvailable extends UserCached {
	available: true;
}

export interface UserUnavailable extends User {
	available: false;
}

export type UserPreviousValues = Pick<User, "login" | "name" | "type" | "broadcasterType" | "description" | "profileImage" | "offlineImage">;

export type UserType = Exclude<Helix.GetUsers.User["type"], ""> | undefined;
export type BroadcasterType = Exclude<Helix.GetUsers.User["broadcaster_type"], ""> | undefined;