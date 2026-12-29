import Module, { VOD, type ModuleEvents, type VODAvailable, type VODPreviousValues, type VODUnavailable } from "../index.js";
import type { Helix } from "twitch.ts";

/** key is video id */
export class VODManager extends Map<string, VOD> {
	getOrCreate(id: string) {
		let vod = this.get(id);
		if (vod != null) return vod;

		vod = new VOD(this, id);
		this.set(id, vod);
		return vod;
	}

	getCachedByStreamID(streamID: string) {
		for (const vod of this.values()) {
			if (vod.isCached() && vod.stream_id === streamID) return vod;
		}
		return undefined;
	}

	/**
	 * @param key Map will have this field as key
	 * @param _streamIDs This is filter, if `undefined`, method will return all VODs created by user specified in `userID`
	 */
	getCachedByUserID(userID: string, key: "id" | "stream_id", _streamIDs?: string[]) {
		const streamIDs = _streamIDs != null ? new Set(_streamIDs) : _streamIDs;
		const vods: Map<string, VOD> = new Map();
		for (const vod of this.values()) {
			if (vod.isCached() && vod.user_id === userID) {
				if (streamIDs != null) {
					vods.set(vod[key], vod);
					streamIDs.delete(vod.stream_id);
				}
				else
					vods.set(vod[key], vod);
			}
		}
		return vods;
	}

	async fetch(options: VODManagerFetchOptionsWithUserID & { returnEvents: true }): Promise<[Map<string, VOD>, VODEventsParameters]>;
	async fetch(options: VODManagerFetchOptionsWithUserID & { returnEvents?: undefined }): Promise<Map<string, VOD>>;
	async fetch(options: VODManagerFetchOptionsWithOneID & { returnEvents: true }): Promise<[VOD, VODEventsParameters]>;
	async fetch(options: VODManagerFetchOptionsWithOneID & { returnEvents?: undefined }): Promise<VOD>;
	async fetch(options: VODManagerFetchOptionsWithManyID & { returnEvents: true }): Promise<[Map<string, VOD>, VODEventsParameters]>;
	async fetch(options: VODManagerFetchOptionsWithManyID & { returnEvents?: undefined }): Promise<Map<string, VOD>>;
	async fetch(options: VODManagerFetchOptions) {
		if (options.id != null) {
			if (typeof options.id === "string") {
				const id = options.id;
				if (!options.force) {
					const vod = this.get(id);
					if (vod?.isCached()) return options.returnEvents ? [vod, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : vod;
				}

				const result = await Module.authorization.getVideos({id, type: "archive", first: 1});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting VOD information failed`, args: {id, ...result}});
				return this.setFromGetVideosRequestData(result.data[0]?.id ?? id, result.data[0], options.returnEvents as any) as VOD | [VOD, VODEventsParameters];
			}
			else {
				const ids = options.id;
				const vods = new Map<string, VOD>();
				if (ids.length < 1) return options.returnEvents ? [vods, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : vods;

				if (!options.force) {
					for (let i = 0; i < ids.length; i++) {
						const vod = this.get(ids[i]);
						if (vod?.isCached()) {
							vods.set(vod.id, vod);
							ids.splice(i, 1);
							i--;
						}
					}
				}

				if (ids.length > 0) {
					const result = await Module.authorization.getVideos({id: ids, type: "archive", first: ids.length});
					if (!result.ok)
						return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting VODs information failed`, args: {ids, ...result}});
					return this.setFromGetVideosRequest(vods, result.data, options?.returnEvents as any) as Map<string, VOD> | [Map<string, VOD>, VODEventsParameters];
				}
				return options.returnEvents ? [vods, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : vods;
			}
		}
		else {
			const vods = this.getCachedByUserID(options.user_id!, options.key ?? "id", typeof options.stream_id === "string" ? [options.stream_id] : options.stream_id);
			if (!options.force)
				return options.returnEvents ? [vods, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : vods;

			const result = await Module.authorization.getVideos({user_id: options.user_id, type: "archive"});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting VODs information failed`, args: {user_id: options.user_id, stream_id: options.stream_id, ...result}});

			return this.setFromGetVideosRequest(vods, result.data) as Map<string, VOD> | [Map<string, VOD>, VODEventsParameters];
		}
	}

	setFromGetVideosRequestData(id: string, entry: Helix.GetVideos.Video | undefined, returnEvents: true): [VOD, VODEventsParameters];
	setFromGetVideosRequestData(id: string, entry: Helix.GetVideos.Video | undefined, returnEvents?: undefined): VOD;
	setFromGetVideosRequestData(id: string, entry: Helix.GetVideos.Video | undefined, returnEvents?: true) {
		const vodsAvailable: ModuleEvents["vodsAvailable"][0][0][] = [];
		const vodsUpdate: ModuleEvents["vodsUpdate"][0][0][] = [];
		const vodsUnavailable: ModuleEvents["vodsUnavailable"][0][0][] = [];
		const vod = this.getOrCreate(id);
		if (vod.isCached()) {
			if (entry != null) {
				let emitted = false;
				const previousValues: VODPreviousValues = {};

				vod.partial = false;
				vod.id = entry.id;
				vod.user_id = entry.user_id;
				if (vod.title !== entry.title) {
					previousValues["title"] = vod.title;
					vod.title = entry.title;
				}
				if (vod.description !== entry.description) {
					previousValues["description"] = vod.description;
					vod.description = entry.description;
				}
				vod.created_at = entry.created_at;
				vod.published_at = entry.published_at;
				vod.url = entry.url;
				if (vod.thumbnail_url !== entry.thumbnail_url) {
					previousValues["thumbnail_url"] = vod.thumbnail_url;
					vod.thumbnail_url = entry.thumbnail_url;
				}
				if (vod.view_count !== entry.view_count) {
					previousValues["view_count"] = vod.view_count;
					vod.view_count = entry.view_count;
				}
				if (vod.language !== entry.language) {
					previousValues["language"] = vod.language;
					vod.language = entry.language;
				}
				vod.duration = entry.duration;
				if (JSON.stringify(vod.muted_segments) !== JSON.stringify(vod.language)) {
					previousValues["muted_segments"] = vod.muted_segments;
					vod.muted_segments = entry.muted_segments;
				}

				if (vod.available === false) {
					vod.available = true;
					vodsAvailable.push([vod as VODAvailable, Object.keys(previousValues).length > 0 ? previousValues : undefined]);
				}

				if (!emitted && Object.keys(previousValues).length > 0) {
					vodsUpdate.push([vod as VODAvailable, previousValues]);
					emitted = true;
				}
			}
			else {
				if (vod.available == true) {
					vod.available = false;
					vodsUnavailable.push(vod as VODUnavailable);
				}
			}
		}
		else {
			if (entry != null) {
				vod.partial = false;
				vod.id = entry.id;
				vod.user_id = entry.user_id;
				vod.title = entry.title;
				vod.description = entry.description;
				vod.created_at = entry.created_at;
				vod.published_at = entry.published_at;
				vod.url = entry.url;
				vod.thumbnail_url = entry.thumbnail_url;
				vod.view_count = entry.view_count;
				vod.language = entry.language;
				vod.duration = entry.duration;
				vod.muted_segments = entry.muted_segments;

				if (vod.available === false) {
					vod.available = true;
					Module.emit("vodsAvailable", [[vod as VODAvailable, undefined]]);
				}
			}
			else {
				if (vod.available === true) {
					vod.available = false;
					Module.emit("vodsUnavailable", [vod as VODUnavailable]);
				}
			}
		}

		if (vodsAvailable.length > 0)
			Module.emit("vodsAvailable", vodsAvailable);
		if (vodsUnavailable.length > 0)
			Module.emit("vodsUnavailable", vodsUnavailable);
		if (vodsUpdate.length > 0)
			Module.emit("vodsUpdate", vodsUpdate);
		return returnEvents ? [vod, {vodsAvailable, vodsUpdate, vodsUnavailable}] : vod;
	}

	setFromGetVideosRequest(vods: Map<string, VOD>, entries: Helix.GetVideos.Video[], returnEvents: true): [Map<string, VOD>, VODEventsParameters];
	setFromGetVideosRequest(vods: Map<string, VOD>, entries: Helix.GetVideos.Video[], returnEvents?: undefined): Map<string, VOD>;
	setFromGetVideosRequest(vods: Map<string, VOD>, entries: Helix.GetVideos.Video[], returnEvents?: true) {
		const vodsAvailable: ModuleEvents["vodsAvailable"][0][0][] = [];
		const vodsUpdate: ModuleEvents["vodsUpdate"][0][0][] = [];
		const vodsUnavailable: ModuleEvents["vodsUnavailable"][0][0][] = [];
		const mappedEntries = Object.fromEntries(entries.map(e => [e.id, e]));
		for (const id of [...vods.keys(), ...Object.keys(mappedEntries)]) {
			const vod = this.getOrCreate(id);
			const entry: Helix.GetVideos.Video | undefined = mappedEntries[id];
			if (vod.isCached()) {
				if (entry != null) {
					let emitted = false;
					const previousValues: VODPreviousValues = {};

					vod.partial = false;
					vod.id = entry.id;
					vod.user_id = entry.user_id;
					if (vod.title !== entry.title) {
						previousValues["title"] = vod.title;
						vod.title = entry.title;
					}
					if (vod.description !== entry.description) {
						previousValues["description"] = vod.description;
						vod.description = entry.description;
					}
					vod.created_at = entry.created_at;
					vod.published_at = entry.published_at;
					vod.url = entry.url;
					if (vod.thumbnail_url !== entry.thumbnail_url) {
						previousValues["thumbnail_url"] = vod.thumbnail_url;
						vod.thumbnail_url = entry.thumbnail_url;
					}
					if (vod.view_count !== entry.view_count) {
						previousValues["view_count"] = vod.view_count;
						vod.view_count = entry.view_count;
					}
					if (vod.language !== entry.language) {
						previousValues["language"] = vod.language;
						vod.language = entry.language;
					}
					vod.duration = entry.duration;
					if (JSON.stringify(vod.muted_segments) !== JSON.stringify(vod.language)) {
						previousValues["muted_segments"] = vod.muted_segments;
						vod.muted_segments = entry.muted_segments;
					}

					if (vod.available === false) {
						vod.available = true;
						Module.emit("vodsAvailable", [[vod as VODAvailable, Object.keys(previousValues).length > 0 ? previousValues : undefined]]);
					}

					if (!emitted && Object.keys(previousValues).length > 0) {
						Module.emit("vodsUpdate", [[vod as VODAvailable, previousValues]]);
						emitted = true;
					}
				}
				else {
					if (vod.available == true) {
						vod.available = false;
						Module.emit("vodsUnavailable", [vod as VODUnavailable]);
					}
				}
			}
			else {
				if (entry != null) {
					vod.partial = false;
					vod.id = entry.id;
					vod.user_id = entry.user_id;
					vod.title = entry.title;
					vod.description = entry.description;
					vod.created_at = entry.created_at;
					vod.published_at = entry.published_at;
					vod.url = entry.url;
					vod.thumbnail_url = entry.thumbnail_url;
					vod.view_count = entry.view_count;
					vod.language = entry.language;
					vod.duration = entry.duration;
					vod.muted_segments = entry.muted_segments;

					if (vod.available === false) {
						vod.available = true;
						Module.emit("vodsAvailable", [[vod as VODAvailable, undefined]]);
					}
				}
				else {
					if (vod.available === true) {
						vod.available = false;
						Module.emit("vodsUnavailable", [vod as VODUnavailable]);
					}
				}
			}
			vods.set(vod.id, vod);
		}

		if (vodsAvailable.length > 0)
			Module.emit("vodsAvailable", vodsAvailable);
		if (vodsUnavailable.length > 0)
			Module.emit("vodsUnavailable", vodsUnavailable);
		if (vodsUpdate.length > 0)
			Module.emit("vodsUpdate", vodsUpdate);
		return returnEvents ? [vods, {vodsAvailable, vodsUpdate, vodsUnavailable}] : vods;
	}
}

export type VODEventsParameters = {
	[K in "vodsAvailable" | "vodsUpdate" | "vodsUnavailable"]: ModuleEvents[K][0];
};

export interface VODManagerFetchOptions extends Pick<Helix.GetVideos.RequestQueryParameters, "user_id" | "id"> {
	force?: true;
	returnEvents?: true;
	/** The ID of the stream that the video originated from. */
	stream_id?: string | string[];
	user_id?: Helix.GetVideos.RequestQueryParameters["user_id"];
	key?: "id" | "stream_id" | undefined;
	id?: Helix.GetVideos.RequestQueryParameters["id"];
}

export interface VODManagerFetchOptionsWithUserID extends Pick<Helix.GetVideos.RequestQueryParameters, "user_id"> {
	force?: true;
	/** The ID of the stream that the video originated from. */
	stream_id?: string | string[];
	user_id: Exclude<Helix.GetVideos.RequestQueryParameters["user_id"], undefined>;
	key?: "id" | "stream_id";
}

export interface VODManagerFetchOptionsWithID extends Pick<Helix.GetVideos.RequestQueryParameters, "id"> {
	force?: true;
	id: Exclude<Helix.GetVideos.RequestQueryParameters["id"], undefined>;
}
export interface VODManagerFetchOptionsWithOneID extends VODManagerFetchOptionsWithID {
	id: string;
}
export interface VODManagerFetchOptionsWithManyID extends VODManagerFetchOptionsWithID {
	id: string[];
}