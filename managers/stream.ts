import Module, {
	type ModuleEvents,
	Stream,
	type StreamLive,
	type StreamOffline,
	type StreamPreviousValues,
} from "../index.js";
import type { Helix } from "twitch.ts";

/** key is user id */
export class StreamManager extends Map<string, Stream> {
	getOrCreate(user_id: string) {
		let stream = this.get(user_id);
		if (stream != null) return stream;

		stream = new Stream(user_id);
		this.set(user_id, stream);
		return stream;
	}

	async fetch(options: StreamsFetchOptions & { userID: string; returnEvents: true }): Promise<[Stream, StreamEventsParameters]>;
	async fetch(options: StreamsFetchOptions & { userID: string; returnEvents: undefined; }): Promise<Stream>;
	async fetch(options: StreamsFetchOptions & { returnEvents: true }): Promise<[Map<string, Stream>, StreamEventsParameters]>;
	async fetch(options: StreamsFetchOptions & { returnEvents: undefined }): Promise<Map<string, Stream>>;
	async fetch(options: StreamsFetchOptions & { userID: string }): Promise<Stream>;
	async fetch(options: StreamsFetchOptions): Promise<Map<string, Stream>>;
	async fetch(options?: undefined): Promise<Map<string, Stream>>;
	async fetch(options?: StreamsFetchOptions) {
		if (typeof options?.userID === "string") {
			if (!options.force) {
				const stream = this.get(options.userID);
				if (stream?.isCached()) return options.returnEvents ? [stream, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : stream;
			}

			const result = await Module.authorization.getStreams({user_id: options.userID, type: "live", first: 1});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting livestream information failed`, args: {userID: options.userID, ...result}});
			return this.setFromGetStreamsRequestData(result.data[0]?.user_id ?? options.userID, result.data[0], options.returnEvents as any) as Stream | [Stream, StreamEventsParameters];
		}
		else {
			const userIDs = options?.userID ?? Array.from(this.keys());
			const streams = new Map<string, Stream>();
			if (userIDs.length < 1) return options?.returnEvents ? [streams, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : streams;

			if (!options?.force) {
				for (let i = 0; i < userIDs.length; i++) {
					const stream = this.get(userIDs[i]);
					if (stream?.isCached()) {
						streams.set(stream.userID, stream);
						userIDs.splice(i, 1);
						i--;
					}
				}
			}

			if (userIDs.length > 0) {
				const result = await Module.authorization.getStreams({user_id: userIDs, type: "live", first: userIDs.length});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting livestreams information failed`, args: {userIDs, ...result}});
				return this.setFromGetStreamsRequest(streams, result.data, options?.returnEvents as any) as Map<string, Stream> | [Map<string, Stream>, StreamEventsParameters];
			}
			return options?.returnEvents ? [streams, {vodsAvailable: [], vodsUpdate: [], vodsUnavailable: []}] : streams;
		}
	}

	setFromGetStreamsRequestData(user_id: string, entry: Helix.GetStreams.Stream | undefined, returnEvents: true): [Stream, StreamEventsParameters];
	setFromGetStreamsRequestData(user_id: string, entry: Helix.GetStreams.Stream | undefined, returnEvents: undefined): Stream;
	setFromGetStreamsRequestData(user_id: string, entry: Helix.GetStreams.Stream | undefined): Stream;
	setFromGetStreamsRequestData(user_id: string, entry: Helix.GetStreams.Stream | undefined, returnEvents?: true) {
		const streamsLive: ModuleEvents["streamsLive"][0][0][] = [];
		const streamsUpdate: ModuleEvents["streamsUpdate"][0][0][] = [];
		const streamsOffline: ModuleEvents["streamsOffline"][0][0][] = [];
		const stream = this.getOrCreate(user_id);
		if (stream.isCached()) {
			if (entry != null) {
				let emitted = false;
				const previousValues: StreamPreviousValues = {};

				stream.partial = false;
				stream.id = entry.id;
				//this.userLogin = entry.user_login;
				//this.userName = entry.user_name;
				const newGameID = entry.game_id.length > 0 ? entry.game_id : undefined;
				if (stream.gameID !== newGameID) {
					previousValues["gameID"] = stream.gameID;
					stream.gameID = newGameID;
				}
				const newGameName = entry.game_name.length > 0 ? entry.game_name : undefined;
				if (stream.gameName !== newGameName) {
					previousValues["gameName"] = stream.gameName;
					stream.gameName = newGameName;
				}
				const newTitle = entry.title.length > 0 ? entry.title : undefined;
				if (stream.title !== newTitle) {
					previousValues["title"] = stream.title;
					stream.title = newTitle;
				}
				if (stream.tags.sort().join("") !== entry.tags.sort().join("")) {
					previousValues["tags"] = stream.tags;
					stream.tags = entry.tags;
				}
				if (stream.viewerCount !== entry.viewer_count) {
					previousValues["viewerCount"] = stream.viewerCount;
					stream.viewerCount = entry.viewer_count;
				}
				stream.startedAt = entry.started_at;
				if (stream.language !== entry.language) {
					previousValues["language"] = stream.language;
					stream.language = entry.language;
				}
				if (stream.thumbnailURL !== entry.thumbnail_url) {
					previousValues["thumbnailURL"] = stream.thumbnailURL;
					stream.thumbnailURL = entry.thumbnail_url;
				}

				if (stream.live === false) {
					stream.live = true;
					if (!emitted) {
						streamsLive.push([stream as StreamLive, Object.keys(previousValues).length > 0 ? previousValues : undefined]);
						emitted = true;
					}
				}

				if (!emitted && Object.keys(previousValues).length > 0) {
					streamsUpdate.push([stream as StreamLive, previousValues]);
					emitted = true;
				}
			}
			else {
				if (stream.live == true) {
					stream.live = false;
					streamsOffline.push(stream as StreamOffline);
				}
			}
		}
		else {
			if (entry != null) {
				stream.partial = false;
				stream.id = entry.id;
				//this.userLogin = entry.user_login;
				//this.userName = entry.user_name;
				stream.gameID = entry.game_id.length > 0 ? entry.game_id : undefined;
				stream.gameName = entry.game_name.length > 0 ? entry.game_name : undefined;
				stream.title = entry.title.length > 0 ? entry.title : undefined;
				stream.tags = entry.tags;
				stream.viewerCount = entry.viewer_count;
				stream.startedAt = entry.started_at;
				stream.language = entry.language;
				stream.thumbnailURL = entry.thumbnail_url;

				if (stream.live === false) {
					stream.live = true;
					streamsLive.push([stream as StreamLive, undefined]);
				}
			}
			else {
				if (stream.live === true) {
					stream.live = false;
					streamsOffline.push(stream as StreamOffline);
				}
			}
		}

		if (streamsLive.length > 0)
			Module.emit("streamsLive", streamsLive);
		if (streamsOffline.length > 0)
			Module.emit("streamsOffline", streamsOffline);
		if (streamsUpdate.length > 0)
			Module.emit("streamsUpdate", streamsUpdate);
		return returnEvents ? [stream, {streamsLive, streamsUpdate, streamsOffline}] : stream;
	}

	setFromGetStreamsRequest(streams: Map<string, Stream>, entries: Helix.GetStreams.Stream[], returnEvents: true): [Map<string, Stream>, StreamEventsParameters];
	setFromGetStreamsRequest(streams: Map<string, Stream>, entries: Helix.GetStreams.Stream[], returnEvents?: undefined): Map<string, Stream>;
	setFromGetStreamsRequest(streams: Map<string, Stream>, entries: Helix.GetStreams.Stream[], returnEvents?: true) {
		const streamsLive: ModuleEvents["streamsLive"][0][0][] = [];
		const streamsUpdate: ModuleEvents["streamsUpdate"][0][0][] = [];
		const streamsOffline: ModuleEvents["streamsOffline"][0][0][] = [];
		const mappedEntries = Object.fromEntries(entries.map(e => [e.id, e]));
		for (const id of [...streams.keys(), ...Object.keys(mappedEntries)]) {
			const stream = this.getOrCreate(id);
			const entry: Helix.GetStreams.Stream | undefined = mappedEntries[id];
			if (stream.isCached()) {
				if (entry != null) {
					let emitted = false;
					const previousValues: StreamPreviousValues = {};

					stream.partial = false;
					stream.id = entry.id;
					//this.userLogin = entry.user_login;
					//this.userName = entry.user_name;
					const newGameID = entry.game_id.length > 0 ? entry.game_id : undefined;
					if (stream.gameID !== newGameID) {
						previousValues["gameID"] = stream.gameID;
						stream.gameID = newGameID;
					}
					const newGameName = entry.game_name.length > 0 ? entry.game_name : undefined;
					if (stream.gameName !== newGameName) {
						previousValues["gameName"] = stream.gameName;
						stream.gameName = newGameName;
					}
					const newTitle = entry.title.length > 0 ? entry.title : undefined;
					if (stream.title !== newTitle) {
						previousValues["title"] = stream.title;
						stream.title = newTitle;
					}
					if (stream.tags.sort().join("") !== entry.tags.sort().join("")) {
						previousValues["tags"] = stream.tags;
						stream.tags = entry.tags;
					}
					if (stream.viewerCount !== entry.viewer_count) {
						previousValues["viewerCount"] = stream.viewerCount;
						stream.viewerCount = entry.viewer_count;
					}
					stream.startedAt = entry.started_at;
					if (stream.language !== entry.language) {
						previousValues["language"] = stream.language;
						stream.language = entry.language;
					}
					if (stream.thumbnailURL !== entry.thumbnail_url) {
						previousValues["thumbnailURL"] = stream.thumbnailURL;
						stream.thumbnailURL = entry.thumbnail_url;
					}

					if (stream.live === false) {
						stream.live = true;
						if (!emitted) {
							streamsLive.push([stream as StreamLive, Object.keys(previousValues).length > 0 ? previousValues : undefined]);
							emitted = true;
						}
					}

					if (!emitted && Object.keys(previousValues).length > 0) {
						streamsUpdate.push([stream as StreamLive, previousValues]);
						emitted = true;
					}
				}
				else {
					if (stream.live == true) {
						stream.live = false;
						streamsOffline.push(stream as StreamOffline);
					}
				}
			}
			else {
				if (entry != null) {
					stream.partial = false;
					stream.id = entry.id;
					//this.userLogin = entry.user_login;
					//this.userName = entry.user_name;
					stream.gameID = entry.game_id.length > 0 ? entry.game_id : undefined;
					stream.gameName = entry.game_name.length > 0 ? entry.game_name : undefined;
					stream.title = entry.title.length > 0 ? entry.title : undefined;
					stream.tags = entry.tags;
					stream.viewerCount = entry.viewer_count;
					stream.startedAt = entry.started_at;
					stream.language = entry.language;
					stream.thumbnailURL = entry.thumbnail_url;

					if (stream.live === false) {
						stream.live = true;
						streamsLive.push([stream as StreamLive, undefined]);
					}
				}
				else {
					if (stream.live === true) {
						stream.live = false;
						streamsOffline.push(stream as StreamOffline);
					}
				}
			}
			streams.set(entry.user_id, stream);
		}

		if (streamsLive.length > 0)
			Module.emit("streamsLive", streamsLive);
		if (streamsOffline.length > 0)
			Module.emit("streamsOffline", streamsOffline);
		if (streamsUpdate.length > 0)
			Module.emit("streamsUpdate", streamsUpdate);
		return returnEvents ? [streams, {streamsLive, streamsUpdate, streamsOffline}] : streams;
	}
}

export interface StreamsFetchOptions {
	userID?: string | string[];
	force?: true;
	returnEvents?: true;
}

export type StreamEventsParameters = {
	[K in "streamsLive" | "streamsUpdate" | "streamsOffline"]: ModuleEvents[K][0];
};