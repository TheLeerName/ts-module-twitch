import Module, {
	type ModuleEvents,
	Stream,
	type StreamLiveFields,
	type StreamOfflineFields,
	type StreamPreviousValues,
} from "../index.js";
import type { EventSub, Helix } from "twitch.ts";

/** key is user id */
export class StreamManager extends Map<string, Stream> {
	getOrCreate<_Stream extends Stream = Stream>(user_id: string) {
		let stream = this.get(user_id) as _Stream | undefined;
		if (stream != null) return stream;

		stream = new Stream(user_id) as _Stream;
		this.set(user_id, stream);
		return stream;
	}

	async fetch(options: StreamsFetchOptions & { userID: string; }): Promise<Stream>;
	async fetch(options: StreamsFetchOptions & { returnEvents: undefined }): Promise<Map<string, Stream>>;
	async fetch(options: StreamsFetchOptions & { userID: string }): Promise<Stream>;
	async fetch(options: StreamsFetchOptions): Promise<Map<string, Stream>>;
	async fetch(options?: undefined): Promise<Map<string, Stream>>;
	async fetch(options?: StreamsFetchOptions) {
		if (typeof options?.userID === "string") {
			if (!options.force) {
				const stream = this.get(options.userID);
				if (stream?.isCached()) return stream;
			}

			const result = await Module.authorization.getStreams({user_id: options.userID, type: "live", first: 1});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting livestream information failed`, args: {userID: options.userID, ...result}});
			return this.setFromGetStreams(result.data[0]?.user_id ?? options.userID, result.data);
		}
		else {
			const userIDs = options?.userID ?? Array.from(this.keys());
			const streams = new Map<string, Stream>();
			if (userIDs.length < 1) return streams;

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
				return this.setFromGetStreams(streams, result.data);
			}
			return streams;
		}
	}

	setFromGetStreams(userID: string, entries: Helix.GetStreams.Stream[]): Stream;
	setFromGetStreams(streams: Map<string, Stream>, entries: Helix.GetStreams.Stream[]): Map<string, Stream>;
	setFromGetStreams(userID_or_streams: string | Map<string, Stream>, entries: Helix.GetStreams.Stream[]) {
		const streamsLive: ModuleEvents["streamsLive"][0][0][] = [];
		const streamsUpdate: ModuleEvents["streamsUpdate"][0][0][] = [];
		const streamsOffline: ModuleEvents["streamsOffline"][0][0][] = [];

		const mappedEntries = Object.fromEntries(entries.map(e => [e.id, e]));
		const isMap = typeof userID_or_streams !== "string";
		let ids = Object.keys(mappedEntries);
		if (isMap)
			ids.push(...userID_or_streams.keys());
		else
			ids.push(userID_or_streams);
		// deduplication
		ids = [...new Set(ids)];
		for (const id of ids) {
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

					if (!stream.live) {
						stream.live = true;
						if (!emitted) {
							streamsLive.push([stream as Stream & StreamLiveFields, Object.keys(previousValues).length > 0 ? previousValues : undefined]);
							emitted = true;
						}
					}

					if (!emitted && Object.keys(previousValues).length > 0) {
						streamsUpdate.push([stream, previousValues]);
						emitted = true;
					}
				}
				else {
					if (stream.live) {
						stream.live = false;
						streamsOffline.push(stream as Stream & StreamOfflineFields);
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

					if (!stream.live) {
						stream.live = true;
						streamsLive.push([stream as Stream & StreamLiveFields, undefined]);
					}
				}
				else {
					if (stream.live) {
						stream.live = false;
						streamsOffline.push(stream as Stream & StreamOfflineFields);
					}
				}
			}
			if (isMap) userID_or_streams.set(entry.user_id, stream);
		}

		if (streamsLive.length > 0)
			Module.emit("streamsLive", streamsLive);
		if (streamsOffline.length > 0)
			Module.emit("streamsOffline", streamsOffline);
		if (streamsUpdate.length > 0)
			Module.emit("streamsUpdate", streamsUpdate);
		return isMap ? userID_or_streams : this.getOrCreate(userID_or_streams);
	}

	/** because broadcaster cant do a shoutout when they is not live */
	setFromEventSubChannelShoutoutCreateData(message: EventSub.ChannelShoutoutCreate.MessageNotification) {
		const streamsLive: ModuleEvents["streamsLive"][0][0][] = [];

		const event = message.payload.event;
		const stream = this.getOrCreate(event.broadcaster_user_id);
		if (!stream.live) {
			stream.live = true;
			streamsLive.push([stream as Stream & StreamLiveFields, undefined]);
		}

		if (streamsLive.length > 0)
			Module.emit("streamsLive", streamsLive);
	}

	setFromEventSubStreamOnlineData(message: EventSub.StreamOnline.MessageNotification) {
		const streamsLive: ModuleEvents["streamsLive"][0][0][] = [];

		const event = message.payload.event;
		const stream = this.getOrCreate(event.broadcaster_user_id);
		if (!stream.live) {
			stream.live = true;
			streamsLive.push([stream as Stream & StreamLiveFields, undefined]);
		}

		if (streamsLive.length > 0)
			Module.emit("streamsLive", streamsLive);
	}

	setFromEventSubStreamOfflineData(message: EventSub.StreamOffline.MessageNotification) {
		const streamsOffline: ModuleEvents["streamsOffline"][0][0][] = [];

		const event = message.payload.event;
		const stream = this.getOrCreate(event.broadcaster_user_id);
		if (stream.live) {
			stream.live = false;
			streamsOffline.push(stream as Stream & StreamOfflineFields);
		}

		if (streamsOffline.length > 0)
			Module.emit("streamsOffline", streamsOffline);
	}
}

export interface StreamsFetchOptions {
	userID?: string | string[];
	force?: true;
}