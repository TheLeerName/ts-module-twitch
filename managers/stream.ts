import Module from "../index.js";
import { StreamState, type StreamStateLiveFields, type StreamStateOfflineFields } from "../states/stream.js";
import { Helix } from "twitch.ts";

export type StreamStatePreviousValues = Pick<StreamState, "live" | "gameID" | "gameName" | "title" | "tags" | "viewerCount" | "language" | "thumbnailURL">;

/** key is user id */
export class StreamStateManager/*<_StreamState extends StreamState = StreamState>*/ extends Map<string, /*_*/StreamState> {
	getOrCreate(user_id: string) {
		let state = this.get(user_id);
		if (state != null) return state;

		state = new StreamState(user_id)/* as _StreamState*/;
		this.set(user_id, state);
		return state;
	}

	async fetch(user_ids: string[], force?: boolean): Promise<Map<string, StreamState & (StreamStateLiveFields | StreamStateOfflineFields)>>;
	async fetch(user_id: string, force?: boolean): Promise<StreamState & (StreamStateLiveFields | StreamStateOfflineFields)>;
	async fetch(user_id_or_ids: string | string[], force?: boolean) {
		if (typeof user_id_or_ids === "string") {
			const user_id = user_id_or_ids;
			if (!force) {
				const state = this.get(user_id);
				if (state != null && state.isCached()) return state;
			}

			const result = await Module.authorization.request(Helix.GetStreams.axiosRequest, {
				user_id: user_id, type: "live", first: 1,
			});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting livestream information failed`, args: {user_id, ...result}});
			return this.setFromGetStreamsRequestData(result.data[0]?.user_id ?? user_id, result.data[0]);
		}
		else {
			const user_ids = user_id_or_ids;
			const streams = new Map<string, StreamState & (StreamStateLiveFields | StreamStateOfflineFields)>();
			if (user_ids.length > 0) {
				if (!force) {
					for (let i = 0; i < user_ids.length; i++) {
						const stream = this.get(user_ids[i]);
						if (stream != null && stream.isCached()) {
							streams.set(stream.userID, stream as StreamState & (StreamStateLiveFields | StreamStateOfflineFields));
							user_ids.splice(i, 1);
							i--;
						}
					}
				}

				const result = await Module.authorization.request(Helix.GetStreams.axiosRequest, {
					user_id: user_ids, type: "live", first: user_ids.length,
				});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {causedBy: `Getting livestreams information failed`, args: {user_ids, ...result}});
				return this.setFromGetStreamsRequest(result.data, streams);
			}
			return streams;
		}
	}

	setFromGetStreamsRequestData(user_id: string, entry: Helix.GetStreams.Stream | undefined) {
		const state = this.getOrCreate(user_id);
		if (state.isCached()) {
			const previousValues: StreamStatePreviousValues = {};

			if (entry != null) {
				state.partial = false;
				state.id = entry.id;
				//this.userLogin = entry.user_login;
				//this.userName = entry.user_name;
				const newGameID = entry.game_id.length > 0 ? entry.game_id : undefined;
				if (state.gameID !== newGameID) {
					previousValues["gameID"] = state.gameID;
					state.gameID = newGameID;
				}
				const newGameName = entry.game_name.length > 0 ? entry.game_name : undefined;
				if (state.gameName !== newGameName) {
					previousValues["gameName"] = state.gameName;
					state.gameName = newGameName;
				}
				const newTitle = entry.title.length > 0 ? entry.title : undefined;
				if (state.title !== newTitle) {
					previousValues["title"] = state.title;
					state.title = newTitle;
				}
				if (state.tags.sort().join("") !== entry.tags.sort().join("")) {
					previousValues["tags"] = state.tags;
					state.tags = entry.tags;
				}
				if (state.viewerCount !== entry.viewer_count) {
					previousValues["viewerCount"] = state.viewerCount;
					state.viewerCount = entry.viewer_count;
				}
				state.startedAt = entry.started_at;
				if (state.language !== entry.language) {
					previousValues["language"] = state.language;
					state.language = entry.language;
				}
				if (state.thumbnailURL !== entry.thumbnail_url) {
					previousValues["thumbnailURL"] = state.thumbnailURL;
					state.thumbnailURL = entry.thumbnail_url;
				}

				if (state.live === false) {
					state.live = true;
					Module.emit("streamsLive", [state as StreamState & StreamStateLiveFields]);
				}
			}
			else {
				if (state.live == true) {
					state.live = false;
					Module.emit("streamsOffline", [state as StreamState & StreamStateOfflineFields]);
				}
			}

			if (Object.keys(previousValues).length > 0)
				Module.emit("streamsUpdate", [[state as StreamState & StreamStateLiveFields, previousValues]]);
		}
		else {
			if (entry != null) {
				state
				state.partial = false;
				state.id = entry.id;
				//this.userLogin = entry.user_login;
				//this.userName = entry.user_name;
				state.gameID = entry.game_id.length > 0 ? entry.game_id : undefined;
				state.gameName = entry.game_name.length > 0 ? entry.game_name : undefined;
				state.title = entry.title.length > 0 ? entry.title : undefined;
				state.tags = entry.tags;
				state.viewerCount = entry.viewer_count;
				state.startedAt = entry.started_at;
				state.language = entry.language;
				state.thumbnailURL = entry.thumbnail_url;

				if (state.live === false) {
					state.live = true;
					Module.emit("streamsLive", [state as StreamState & StreamStateLiveFields]);
				}
			}
			else {
				if (state.live === true) {
					state.live = false;
					Module.emit("streamsOffline", [state as StreamState & StreamStateOfflineFields]);
				}
			}
		}
		return state;
	}
	setFromGetStreamsRequest(entries: Helix.GetStreams.Stream[], streams?: Map<string, StreamState & (StreamStateLiveFields | StreamStateOfflineFields)>) {
		streams ??= new Map();
		const streamsLive: (StreamState & StreamStateLiveFields)[] = [];
		const streamsOffline: (StreamState & StreamStateOfflineFields)[] = [];
		const streamsUpdate: [(StreamState & StreamStateLiveFields), StreamStatePreviousValues][] = [];
		for (const entry of entries) {
			const state = this.getOrCreate(entry.user_id);
			if (state.isCached()) {
				const previousValues: StreamStatePreviousValues = {};

				if (entry != null) {
					state.partial = false;
					state.id = entry.id;
					//this.userLogin = entry.user_login;
					//this.userName = entry.user_name;
					const newGameID = entry.game_id.length > 0 ? entry.game_id : undefined;
					if (state.gameID !== newGameID) {
						previousValues["gameID"] = state.gameID;
						state.gameID = newGameID;
					}
					const newGameName = entry.game_name.length > 0 ? entry.game_name : undefined;
					if (state.gameName !== newGameName) {
						previousValues["gameName"] = state.gameName;
						state.gameName = newGameName;
					}
					const newTitle = entry.title.length > 0 ? entry.title : undefined;
					if (state.title !== newTitle) {
						previousValues["title"] = state.title;
						state.title = newTitle;
					}
					if (state.tags.sort().join("") !== entry.tags.sort().join("")) {
						previousValues["tags"] = state.tags;
						state.tags = entry.tags;
					}
					if (state.viewerCount !== entry.viewer_count) {
						previousValues["viewerCount"] = state.viewerCount;
						state.viewerCount = entry.viewer_count;
					}
					state.startedAt = entry.started_at;
					if (state.language !== entry.language) {
						previousValues["language"] = state.language;
						state.language = entry.language;
					}
					if (state.thumbnailURL !== entry.thumbnail_url) {
						previousValues["thumbnailURL"] = state.thumbnailURL;
						state.thumbnailURL = entry.thumbnail_url;
					}

					if (state.live === false) {
						state.live = true;
						streamsLive.push(state as StreamState & StreamStateLiveFields);
					}
				}
				else {
					if (state.live == true) {
						state.live = false;
						streamsOffline.push(state as StreamState & StreamStateOfflineFields);
					}
				}

				if (Object.keys(previousValues).length > 0)
					streamsUpdate.push([state as StreamState & StreamStateLiveFields, previousValues]);
				streams.set(state.userID, state as StreamState & (StreamStateLiveFields | StreamStateOfflineFields));
			}
			else {
				if (entry != null) {
					state.partial = false;
					state.id = entry.id;
					//this.userLogin = entry.user_login;
					//this.userName = entry.user_name;
					state.gameID = entry.game_id.length > 0 ? entry.game_id : undefined;
					state.gameName = entry.game_name.length > 0 ? entry.game_name : undefined;
					state.title = entry.title.length > 0 ? entry.title : undefined;
					state.tags = entry.tags;
					state.viewerCount = entry.viewer_count;
					state.startedAt = entry.started_at;
					state.language = entry.language;
					state.thumbnailURL = entry.thumbnail_url;

					if (state.live === false) {
						state.live = true;
						streamsLive.push(state as StreamState & StreamStateLiveFields);
					}
				}
				else {
					if (state.live === true) {
						state.live = false;
						streamsOffline.push(state as StreamState & StreamStateOfflineFields);
					}
				}
				streams.set(state.userID, state as StreamState & (StreamStateLiveFields | StreamStateOfflineFields));
			}
		}

		if (streamsLive.length > 0)
			Module.emit("streamsLive", streamsLive);
		if (streamsOffline.length > 0)
			Module.emit("streamsOffline", streamsOffline);
		if (streamsUpdate.length > 0)
			Module.emit("streamsUpdate", streamsUpdate);
		return streams;
	}
}