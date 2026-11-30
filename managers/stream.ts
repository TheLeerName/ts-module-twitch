import Module from "../index.js";
import { StreamState, type StreamStateCached } from "../states/stream.js";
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

	async fetch(user_ids: string[]): Promise<Map<string, StreamState>>;
	async fetch(user_id: string): Promise<StreamState>;
	async fetch(user_id_or_ids: string | string[]) {
		if (typeof user_id_or_ids === "string") {
			const user_id = user_id_or_ids;
			const result = await Module.authorization.request(Helix.GetStreams.axiosRequest, {
				user_id: user_id, type: "live", first: 1,
			});
			if (!result.ok)
				return Module.fatalWithDisabling(`Module was disabled`, {error: `Getting livestream information failed`, args: {user_id, ...result}});
			return this.setFromGetStreamsRequestData(result.data[0]?.user_id ?? user_id, result.data[0]);
		}
		else {
			const user_ids = user_id_or_ids;
			if (user_ids.length > 0) {
				const result = await Module.authorization.request(Helix.GetStreams.axiosRequest, {
					user_id: user_ids, type: "live", first: user_ids.length,
				});
				if (!result.ok)
					return Module.fatalWithDisabling(`Module was disabled`, {error: `Getting livestreams information failed`, args: {user_ids, ...result}});
				return this.setFromGetStreamsRequest(result.data);
			}
			return new Map();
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
					Module.emit("streamsLive", [state]);
				}
			}
			else {
				if (state.live == true) {
					state.live = false;
					Module.emit("streamsOffline", [state]);
				}
			}

			if (Object.keys(previousValues).length > 0)
				Module.emit("streamsUpdate", [[state, previousValues]]);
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
					Module.emit("streamsLive", [state as StreamStateCached]);
				}
			}
			else {
				if (state.live === true) {
					state.live = false;
					Module.emit("streamsOffline", [state]);
				}
			}
		}
		return state;
	}
	setFromGetStreamsRequest(entries: Helix.GetStreams.Stream[]) {
		const streams: Map<string, StreamState> = new Map();
		const streamsLive: StreamStateCached[] = [];
		const streamsOffline: StreamState[] = [];
		const streamsUpdate: [StreamStateCached, StreamStatePreviousValues][] = [];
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
						streamsLive.push(state);
					}
				}
				else {
					if (state.live == true) {
						state.live = false;
						streamsOffline.push(state);
					}
				}

				if (Object.keys(previousValues).length > 0)
					streamsUpdate.push([state, previousValues]);
				streams.set(state.userID, state);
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
						streamsLive.push(state as StreamStateCached);
					}
				}
				else {
					if (state.live === true) {
						state.live = false;
						streamsOffline.push(state);
					}
				}
				streams.set(state.userID, state);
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