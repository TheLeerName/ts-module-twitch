import Module, {
	type User,
	type VODManager,
	type VODsFetchOptions,
} from "../index.js";
import type { Helix } from "twitch.ts";

export class VOD implements Partial<Pick<Helix.GetVideos.Video, "id" | "user_id" | "stream_id" | "title" | "description" | "created_at" | "published_at" | "url" | "thumbnail_url" | "view_count" | "language" | "duration" | "muted_segments">> {
	partial = true;
	available = false;
	id: string;
	stream_id?: string;
	user_id?: string;
	title?: string;
	description?: string;
	created_at?: string;
	published_at?: string;
	url?: string;
	thumbnail_url?: string;
	view_count?: number;
	language?: string;
	duration?: string;
	muted_segments?: Helix.GetVideos.MutedSegment[] | null;

	get user() {
		return this.user_id != null ? Module.users.getOrCreate(this.user_id) : undefined;
	}

	isCached(): this is VODCached {
		return !this.partial;
	}
	isAvailable(): this is VODAvailable {
		return !this.partial && this.available;
	}

	async fetch(options?: VODFetchOptions) {
		return await this.manager.fetch({...options, id: this.id});
	}

	readonly manager: VODManager;
	constructor(manager: VODManager, id: string) {
		this.manager = manager;
		this.id = id;
	}
}

export interface VODCached extends VOD {
	partial: false;
	stream_id: string;
	user_id: string;
	title: string;
	description: string;
	created_at: string;
	published_at: string;
	url: string;
	thumbnail_url: string;
	view_count: number;
	language: string;
	duration: string;
	muted_segments: Helix.GetVideos.MutedSegment[] | null;
	user: User;
}

export interface VODAvailable extends VODCached {
	available: true;
}

export interface VODUnavailable extends VOD {
	available: false;
}

export type VODPreviousValues = Pick<VOD, "title" | "description" | "thumbnail_url" | "view_count" | "language" | "muted_segments">;

export type VODFetchOptions = Omit<VODsFetchOptions, "id" | "user_id" | "stream_id" | "key">;