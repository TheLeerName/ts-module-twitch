import Module from "../index.js";
import { Helix } from "twitch.ts";

//export class Games extends Array<string> {
	/** @returns If `game` wasn't added, then `-1`, otherwise new length of array */
	/*add(game: string) {
		if (this.length < 1)
			return this.push(game);
		if (this[this.length - 1] !== game)
			return this.push(game);
		return -1;
	}
	clear() {
		while (this.length > 0) this.pop();
		return this;
	}
}*/

export interface IStreamState {
	/** The ID of the user that’s broadcasting the stream. */
	userID: string;
	live: boolean;
	/** An ID that identifies the stream. */
	id: string;
	/** The user’s login name. */
	//userLogin: string;
	/** The user’s display name. */
	//userName: string;
	/** The ID of the category or game being streamed. */
	gameID?: string;
	/** The name of the category or game being streamed. */
	gameName?: string;
	/** The stream's title. */
	title?: string;
	/** The tags applied to the stream. */
	tags: string[];
	/** **Integer**. The number of users watching the stream. */
	viewerCount: number;
	/** The UTC date and time (in RFC3339 format) of when the broadcast began. */
	startedAt: string;
	/** The language that the stream uses. This is an ISO 639-1 two-letter language code or `other` if the stream uses a language not in the list of [supported stream languages](https://help.twitch.tv/s/article/languages-on-twitch#streamlang). */
	language: string;
	/** A URL to an image of a frame from the last 5 minutes of the stream. Replace the width and height placeholders in the URL ({width}x{height}) with the size of the image you want, in pixels. */
	thumbnailURL: string;
}

export class StreamState implements Partial<IStreamState> {
	partial = true;
	userID: string;
	live?: boolean;
	id?: string;
	//userLogin?: string;
	//userName?: string;
	gameID?: string;
	gameName?: string;
	title?: string;
	tags?: string[];
	viewerCount?: number;
	startedAt?: string;
	language?: string;
	thumbnailURL?: string;

	//readonly channel: ChannelState;
	//readonly manager: StreamStateManager;

	get user() {
		return Module.users.getOrCreate(this.userID);
	}
	get manager() {
		return Module.streams;
	}

	constructor(userID: string) {
		this.userID = userID;
	}

	isCached(): this is this & StreamStateCachedFields {
		return (this as any).partial === false;
	}
	isLive(): this is this & StreamStateLiveFields {
		return this.isCached() && this.live === true;
	}
	isOffline(): this is this & StreamStateOfflineFields {
		return this.live === false;
	}

	async fetch() {
		await this.manager.fetch(this.userID);
		return this as this & (StreamStateLiveFields | StreamStateOfflineFields);
	}

	setFromGetStreamsRequestData(entry?: Helix.GetStreams.Stream) {
		this.manager.setFromGetStreamsRequestData(this.userID, entry);
		return this;
	}
}

export interface StreamStateCachedFields {
	partial: false;
	live: boolean;
	id: string;
	tags: string[];
	viewerCount: number;
	startedAt: string;
	language: string;
	thumbnailURL: string;
}

export interface StreamStateLiveFields extends StreamStateCachedFields {
	live: true;
}

export interface StreamStateOfflineFields {
	live: false;
}