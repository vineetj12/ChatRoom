import { WebSocket, WebSocketServer } from "ws";
import { PrismaClient } from "@prisma/client";

const PORT = Number(process.env.PORT ?? 8080);
const prisma = new PrismaClient();
const GEMINI_API_KEY = process.env.GEMINI_API_KEY ?? "";
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
const GEMINI_NAME = "gemini";
const GEMINI_REQUEST_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS ?? 30000);
const GEMINI_MAX_RETRIES = Number(process.env.GEMINI_MAX_RETRIES ?? 2);

type ClientData = {
	name: string;
};

type ChatPayload = {
	type: "chat";
	text: string;
};

type ImagePayload = {
	type: "image";
	image: {
		fileName: string;
		mimeType: string;
		width: number;
		height: number;
		originalBytes: number;
		processedBytes: number;
		packedDataBase64: string;
		bitLength: number;
		codebook: Record<string, string>;
	};
};

type AudioPayload = {
	type: "audio";
	audio: {
		fileName: string;
		mimeType: string;
		durationSeconds: number;
		sampleRate: number;
		channels: number;
		strategy?: string;
		prepareMs?: number;
		totalSendMs?: number;
		sentAtEpochMs?: number;
		originalBytes: number;
		processedBytes: number;
		packedDataBase64: string;
		bitLength: number;
		codebook: Record<string, string>;
	};
};

type OutgoingMessage = {
	sender: string;
	content: string;
};

const wss = new WebSocketServer({ port: PORT });
const clients = new Map<WebSocket, ClientData>();

async function saveMessage(sender: string, content: string): Promise<void> {
	await prisma.message.create({
		data: {
			sender,
			content,
		},
	});
}

function extractChatText(rawText: string): string {
	let payload: ChatPayload | null = null;
	try {
		payload = JSON.parse(rawText) as ChatPayload;
	} catch {
		payload = null;
	}

	if (payload && payload.type === "chat" && payload.text.trim()) {
		return payload.text.trim();
	}

	return rawText;
}

function getGeminiPrompt(content: string): string | null {
	const trimmed = content.trim();
	if (/^@gemini\b/i.test(trimmed)) {
		return trimmed.replace(/^@gemini\b\s*/i, "").trim() || null;
	}

	if (/^\/gemini\b/i.test(trimmed)) {
		return trimmed.replace(/^\/gemini\b\s*/i, "").trim() || null;
	}

	return null;
}

async function getGeminiReply(prompt: string, username: string): Promise<string> {
	if (!GEMINI_API_KEY) {
		return "Gemini is not configured yet. Set GEMINI_API_KEY in your .env file.";
	}

	let response: Response | null = null;
	let lastError: unknown;

	for (let attempt = 0; attempt <= GEMINI_MAX_RETRIES; attempt += 1) {
		try {
			response = await fetch(
				`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
					},
					signal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
					body: JSON.stringify({
						contents: [
							{
								role: "user",
								parts: [
									{
										text: `You are '${GEMINI_NAME}' in a chat room. Keep responses short and friendly. User ${username} says: ${prompt}`,
									},
								],
							},
						],
					}),
				}
			);
			break;
		} catch (error: unknown) {
			lastError = error;
			if (attempt >= GEMINI_MAX_RETRIES) {
				throw error;
			}

			const backoffMs = 500 * (attempt + 1);
			await new Promise((resolve) => setTimeout(resolve, backoffMs));
		}
	}

	if (!response) {
		throw lastError ?? new Error("Gemini request failed without response.");
	}

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Gemini API error ${response.status}: ${errorText}`);
	}

	const json = (await response.json()) as {
		candidates?: Array<{
			content?: {
				parts?: Array<{ text?: string }>;
			};
		}>;
	};

	const reply = json.candidates?.[0]?.content?.parts
		?.map((part) => part.text ?? "")
		.join("")
		.trim();

	if (!reply) {
		return "I did not get a response from Gemini this time.";
	}

	return reply;
}

function broadcast(message: string, except?: WebSocket): void {
	broadcastPayload(parseOutgoingMessage(message), except);
}

function broadcastPayload(payload: unknown, except?: WebSocket): void {
	const wireData = JSON.stringify(payload);
	for (const client of wss.clients) {
		if (client.readyState !== WebSocket.OPEN) {
			continue;
		}
		if (client === except) {
			continue;
		}
		client.send(wireData);
	}
}

function parseOutgoingMessage(text: string): OutgoingMessage {
	const colonIndex = text.indexOf(":");
	if (colonIndex > 0) {
		const sender = text.slice(0, colonIndex).trim();
		const content = text.slice(colonIndex + 1).trim();
		if (sender && content) {
			return { sender, content };
		}
	}

	return { sender: "system", content: text };
}

function sendToClient(socket: WebSocket, sender: string, content: string): void {
	socket.send(JSON.stringify({ sender, content }));
}

function parseIncomingPayload(rawText: string): ChatPayload | ImagePayload | AudioPayload | null {
	try {
		const parsed = JSON.parse(rawText) as unknown;
		if (!parsed || typeof parsed !== "object") {
			return null;
		}

		const candidate = parsed as {
			type?: unknown;
			text?: unknown;
			image?: {
				fileName?: unknown;
				mimeType?: unknown;
				width?: unknown;
				height?: unknown;
				originalBytes?: unknown;
				processedBytes?: unknown;
				packedDataBase64?: unknown;
				bitLength?: unknown;
				codebook?: unknown;
			};
			audio?: {
				fileName?: unknown;
				mimeType?: unknown;
				durationSeconds?: unknown;
				sampleRate?: unknown;
				channels?: unknown;
				strategy?: unknown;
				prepareMs?: unknown;
				totalSendMs?: unknown;
				sentAtEpochMs?: unknown;
				originalBytes?: unknown;
				processedBytes?: unknown;
				packedDataBase64?: unknown;
				bitLength?: unknown;
				codebook?: unknown;
			};
		};

		if (candidate.type === "chat" && typeof candidate.text === "string") {
			return { type: "chat", text: candidate.text };
		}

		if (
			candidate.type === "image" &&
			typeof candidate.image?.fileName === "string" &&
			typeof candidate.image?.mimeType === "string" &&
			typeof candidate.image?.width === "number" &&
			typeof candidate.image?.height === "number" &&
			typeof candidate.image?.originalBytes === "number" &&
			typeof candidate.image?.processedBytes === "number" &&
			typeof candidate.image?.packedDataBase64 === "string" &&
			typeof candidate.image?.bitLength === "number" &&
			candidate.image?.codebook &&
			typeof candidate.image?.codebook === "object"
		) {
			return {
				type: "image",
				image: {
					fileName: candidate.image.fileName,
					mimeType: candidate.image.mimeType,
					width: candidate.image.width,
					height: candidate.image.height,
					originalBytes: candidate.image.originalBytes,
					processedBytes: candidate.image.processedBytes,
					packedDataBase64: candidate.image.packedDataBase64,
					bitLength: candidate.image.bitLength,
					codebook: candidate.image.codebook as Record<string, string>,
				},
			};
		}

		if (
			candidate.type === "audio" &&
			typeof candidate.audio?.fileName === "string" &&
			typeof candidate.audio?.mimeType === "string" &&
			typeof candidate.audio?.durationSeconds === "number" &&
			typeof candidate.audio?.sampleRate === "number" &&
			typeof candidate.audio?.channels === "number" &&
			typeof candidate.audio?.originalBytes === "number" &&
			typeof candidate.audio?.processedBytes === "number" &&
			typeof candidate.audio?.packedDataBase64 === "string" &&
			typeof candidate.audio?.bitLength === "number" &&
			candidate.audio?.codebook &&
			typeof candidate.audio?.codebook === "object"
		) {
			return {
				type: "audio",
				audio: {
					fileName: candidate.audio.fileName,
					mimeType: candidate.audio.mimeType,
					durationSeconds: candidate.audio.durationSeconds,
					sampleRate: candidate.audio.sampleRate,
					channels: candidate.audio.channels,
					strategy:
						typeof candidate.audio.strategy === "string" ? candidate.audio.strategy : undefined,
					prepareMs:
						typeof candidate.audio.prepareMs === "number" ? candidate.audio.prepareMs : undefined,
					totalSendMs:
						typeof candidate.audio.totalSendMs === "number"
							? candidate.audio.totalSendMs
							: undefined,
					sentAtEpochMs:
						typeof candidate.audio.sentAtEpochMs === "number"
							? candidate.audio.sentAtEpochMs
							: undefined,
					originalBytes: candidate.audio.originalBytes,
					processedBytes: candidate.audio.processedBytes,
					packedDataBase64: candidate.audio.packedDataBase64,
					bitLength: candidate.audio.bitLength,
					codebook: candidate.audio.codebook as Record<string, string>,
				},
			};
		}
	} catch {
		return null;
	}

	return null;
}

function validateImagePayload(image: ImagePayload["image"]): string | null {
	if (!/^image\//.test(image.mimeType)) {
		return "Unsupported image mime type.";
	}

	if (image.width <= 0 || image.height <= 0 || image.width > 10000 || image.height > 10000) {
		return "Invalid image dimensions.";
	}

	if (image.packedDataBase64.length > 10_000_000) {
		return "Compressed image payload is too large.";
	}

	if (image.bitLength <= 0) {
		return "Compressed image payload is invalid.";
	}

	return null;
}

function validateAudioPayload(audio: AudioPayload["audio"]): string | null {
	if (!/^audio\//.test(audio.mimeType)) {
		return "Unsupported audio mime type.";
	}

	if (!Number.isFinite(audio.durationSeconds) || audio.durationSeconds <= 0 || audio.durationSeconds > 1800) {
		return "Invalid audio duration.";
	}

	if (!Number.isFinite(audio.sampleRate) || audio.sampleRate <= 0 || audio.sampleRate > 192000) {
		return "Invalid audio sample rate.";
	}

	if (!Number.isFinite(audio.channels) || audio.channels <= 0 || audio.channels > 8) {
		return "Invalid audio channel count.";
	}

	if (
		audio.prepareMs !== undefined &&
		(!Number.isFinite(audio.prepareMs) || audio.prepareMs < 0 || audio.prepareMs > 120_000)
	) {
		return "Invalid audio preparation timing.";
	}

	if (
		audio.totalSendMs !== undefined &&
		(!Number.isFinite(audio.totalSendMs) || audio.totalSendMs < 0 || audio.totalSendMs > 120_000)
	) {
		return "Invalid audio send timing.";
	}

	if (
		audio.sentAtEpochMs !== undefined &&
		(!Number.isFinite(audio.sentAtEpochMs) || audio.sentAtEpochMs < 1_600_000_000_000)
	) {
		return "Invalid audio timestamp.";
	}

	if (audio.packedDataBase64.length > 12_000_000) {
		return "Compressed audio payload is too large.";
	}

	if (audio.bitLength <= 0) {
		return "Compressed audio payload is invalid.";
	}

	return null;
}

wss.on("connection", (socket) => {
	const generatedName = `user-${Math.floor(Math.random() * 10000)}`;
	clients.set(socket, { name: generatedName });

	sendToClient(socket, "system", `Connected to chat room as ${generatedName}`);
	sendToClient(socket, "system", "Use command /name yourName to rename yourself.");
	sendToClient(socket, "system", "Talk to Gemini with @gemini your message or /gemini your message.");
	broadcast(`${generatedName} joined the room.`, socket);

	socket.on("message", (raw) => {
		const text = raw.toString().trim();
		const current = clients.get(socket);
		if (!current || !text) {
			return;
		}

		if (text.startsWith("/name ")) {
			const next = text.slice(6).trim();
			if (!next) {
				sendToClient(socket, "system", "Name cannot be empty.");
				return;
			}
			const oldName = current.name;
			current.name = next;
			sendToClient(socket, "system", `You are now known as ${next}`);
			broadcast(`${oldName} is now known as ${next}`, socket);
			return;
		}

		const payload = parseIncomingPayload(text);
		if (payload && payload.type === "image") {
			const imageError = validateImagePayload(payload.image);
			if (imageError) {
				sendToClient(socket, "system", imageError);
				return;
			}

			broadcastPayload(
				{
					sender: current.name,
					type: "image",
					image: payload.image,
				},
				socket
			);

			void saveMessage(
				current.name,
				`[image] ${payload.image.fileName} (${Math.round(payload.image.processedBytes / 1024)}KB)`
			).catch((error: unknown) => {
				console.error("Failed to store image message:", error);
			});
			return;
		}

		if (payload && payload.type === "audio") {
			const audioError = validateAudioPayload(payload.audio);
			if (audioError) {
				sendToClient(socket, "system", audioError);
				return;
			}

			broadcastPayload(
				{
					sender: current.name,
					type: "audio",
					audio: payload.audio,
				},
				socket
			);

			void saveMessage(
				current.name,
				`[audio] ${payload.audio.fileName} (${Math.round(payload.audio.processedBytes / 1024)}KB)`
			).catch((error: unknown) => {
				console.error("Failed to store audio message:", error);
			});
			return;
		}

		const content = extractChatText(text);

		void saveMessage(current.name, content).catch((error: unknown) => {
			console.error("Failed to store message:", error);
		});
		broadcast(`${current.name}: ${content}`);

		const geminiPrompt = getGeminiPrompt(content);
		if (!geminiPrompt) {
			return;
		}

		void getGeminiReply(geminiPrompt, current.name)
			.then(async (reply) => {
				broadcast(`${GEMINI_NAME}: ${reply}`);
				await saveMessage(GEMINI_NAME, reply);
			})
			.catch((error: unknown) => {
				console.error("Gemini response failed:", error);
				sendToClient(
					socket,
					GEMINI_NAME,
					"I cannot reach Gemini right now (network timeout). Please try again in a few seconds."
				);
			});
	});

	socket.on("close", () => {
		const data = clients.get(socket);
		clients.delete(socket);
		if (data) {
			broadcast(`${data.name} left the room.`);
		}
	});
});

console.log(`WebSocket chat server running on ws://localhost:${PORT}`);

process.on("SIGINT", () => {
	void prisma.$disconnect().finally(() => process.exit(0));
});

process.on("SIGTERM", () => {
	void prisma.$disconnect().finally(() => process.exit(0));
});
