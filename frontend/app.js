class ChatApp {
    constructor() {
        this.ws = null;
        this.username = null;
        this.isConnected = false;
        this.isJoining = false;
        this.recentMessageKeys = new Map();
        this.serverAssignedName = null;
        this.pendingImage = null;
        this.pendingImageSignature = null;
        this.pendingAudio = null;
        this.pendingAudioSignature = null;

        this.joinScreen = document.getElementById('joinScreen');
        this.chatScreen = document.getElementById('chatScreen');
        this.usernameInput = document.getElementById('usernameInput');
        this.joinBtn = document.getElementById('joinBtn');
        this.joinError = document.getElementById('joinError');
        this.leaveBtn = document.getElementById('leaveBtn');
        this.messageInput = document.getElementById('messageInput');
        this.sendBtn = document.getElementById('sendBtn');
        this.sendImageBtn = document.getElementById('sendImageBtn');
        this.imageInput = document.getElementById('imageInput');
        this.sendAudioBtn = document.getElementById('sendAudioBtn');
        this.audioInput = document.getElementById('audioInput');
        this.messagesContainer = document.getElementById('messagesContainer');
        this.userDisplay = document.getElementById('userDisplay');
        this.imageDiagnostics = document.getElementById('imageDiagnostics');
        this.audioDiagnostics = document.getElementById('audioDiagnostics');
        this.inputError = document.getElementById('inputError');
        this.toast = document.getElementById('toast');

        this.initEventListeners();
    }

    initEventListeners() {
        this.joinBtn.addEventListener('click', () => this.handleJoin());
        this.usernameInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.handleJoin();
        });

        this.leaveBtn.addEventListener('click', () => this.handleLeave());

        this.sendBtn.addEventListener('click', () => this.handleSendMessage());
        this.messageInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.handleSendMessage();
        });

        this.sendImageBtn.addEventListener('click', () => {
            this.clearError(this.inputError);
            const file = this.imageInput.files && this.imageInput.files[0];
            if (!file) {
                this.showError(this.inputError, 'Please select an image first');
                return;
            }
            void this.handleSendImage(file);
        });

        this.sendAudioBtn.addEventListener('click', () => {
            this.clearError(this.inputError);
            const file = this.audioInput.files && this.audioInput.files[0];
            if (!file) {
                this.showError(this.inputError, 'Please select an audio file first');
                return;
            }
            void this.handleSendAudio(file);
        });

        this.imageInput.addEventListener('change', () => {
            this.clearError(this.inputError);
            const file = this.imageInput.files && this.imageInput.files[0];
            if (!file) {
                this.pendingImage = null;
                this.pendingImageSignature = null;
                return;
            }

            void this.prepareSelectedImage(file);
        });

        this.audioInput.addEventListener('change', () => {
            this.clearError(this.inputError);
            const file = this.audioInput.files && this.audioInput.files[0];
            if (!file) {
                this.pendingAudio = null;
                this.pendingAudioSignature = null;
                return;
            }

            void this.prepareSelectedAudio(file);
        });
    }

    getFileSignature(file) {
        return `${file.name}|${file.size}|${file.lastModified}`;
    }

    logImageCompression(eventType, details) {
        const {
            fileName,
            originalBytes,
            processedBytes,
            huffmanBytes,
            huffmanIntegrityOk,
        } = details;
        const lossyReduction = this.getReductionPercent(originalBytes, processedBytes);
        const huffmanReduction = this.getReductionPercent(processedBytes, huffmanBytes);
        const totalReduction = this.getReductionPercent(originalBytes, huffmanBytes);

        console.log(
            `[image:${eventType}] ${fileName} | ` +
            `${this.formatBytes(originalBytes)} -> ${this.formatBytes(processedBytes)} -> ${this.formatBytes(huffmanBytes)} | ` +
            `lossy=${lossyReduction}% huffman=${huffmanReduction}% total=${totalReduction}% | ` +
            `integrity=${huffmanIntegrityOk ? 'OK' : 'FAILED'}`
        );
    }

    logAudioCompression(eventType, details) {
        const {
            fileName,
            originalBytes,
            processedBytes,
            huffmanBytes,
            huffmanIntegrityOk,
            strategy,
            prepareMs,
            totalSendMs,
        } = details;
        const lossyReduction = this.getReductionPercent(originalBytes, processedBytes);
        const huffmanReduction = this.getReductionPercent(processedBytes, huffmanBytes);
        const totalReduction = this.getReductionPercent(originalBytes, huffmanBytes);

        console.log(
            `[audio:${eventType}] ${fileName} | strategy=${strategy || 'unknown'} | ` +
            `${this.formatBytes(originalBytes)} -> ${this.formatBytes(processedBytes)} -> ${this.formatBytes(huffmanBytes)} | ` +
            `lossy=${lossyReduction}% huffman=${huffmanReduction}% total=${totalReduction}% | ` +
            `prepareMs=${Number(prepareMs || 0)} totalSendMs=${Number(totalSendMs || 0)} | ` +
            `integrity=${huffmanIntegrityOk ? 'OK' : 'FAILED'}`
        );
    }

    async prepareSelectedImage(file) {
        if (!file.type.startsWith('image/')) {
            this.showError(this.inputError, 'Please select an image file');
            this.pendingImage = null;
            this.pendingImageSignature = null;
            return null;
        }

        if (file.size > 12 * 1024 * 1024) {
            this.showError(this.inputError, 'Image is too large (max 12 MB)');
            this.pendingImage = null;
            this.pendingImageSignature = null;
            return null;
        }

        try {
            const compressed = await this.compressImage(file);
            const bytes = new Uint8Array(compressed.arrayBuffer);
            const huffman = this.huffmanEncode(bytes);
            const verifyBytes = this.huffmanDecode(huffman.packedBytes, huffman.bitLength, huffman.codebook);
            const huffmanIntegrityOk = this.uint8ArraysEqual(bytes, verifyBytes);

            if (!huffmanIntegrityOk) {
                throw new Error('Huffman integrity check failed: decoded payload does not match source bytes');
            }

            this.pendingImage = {
                signature: this.getFileSignature(file),
                fileName: file.name,
                originalBytes: file.size,
                processedBytes: bytes.length,
                compressed,
                huffman,
            };
            this.pendingImageSignature = this.pendingImage.signature;

            this.showImageDiagnostics({
                mode: 'select',
                fileName: file.name,
                originalBytes: file.size,
                processedBytes: bytes.length,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
            });

            this.logImageCompression('select', {
                fileName: file.name,
                originalBytes: file.size,
                processedBytes: bytes.length,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
            });

            return this.pendingImage;
        } catch (error) {
            console.error('Image preparation failed:', error);
            this.pendingImage = null;
            this.pendingImageSignature = null;
            this.showError(this.inputError, 'Failed to compress selected image');
            return null;
        }
    }

    async prepareSelectedAudio(file) {
        if (!file.type.startsWith('audio/')) {
            this.showError(this.inputError, 'Please select an audio file');
            this.pendingAudio = null;
            this.pendingAudioSignature = null;
            return null;
        }

        if (file.size > 20 * 1024 * 1024) {
            this.showError(this.inputError, 'Audio is too large (max 20 MB)');
            this.pendingAudio = null;
            this.pendingAudioSignature = null;
            return null;
        }

        try {
            const preparationStart = performance.now();
            const compressed = await this.compressAudio(file);
            const bytes = new Uint8Array(compressed.arrayBuffer);
            const huffman = this.huffmanEncode(bytes);
            const verifyBytes = this.huffmanDecode(huffman.packedBytes, huffman.bitLength, huffman.codebook);
            const huffmanIntegrityOk = this.uint8ArraysEqual(bytes, verifyBytes);
            const prepareMs = Math.round(performance.now() - preparationStart);

            if (!huffmanIntegrityOk) {
                throw new Error('Huffman integrity check failed for audio payload');
            }

            this.pendingAudio = {
                signature: this.getFileSignature(file),
                fileName: file.name,
                originalBytes: file.size,
                processedBytes: bytes.length,
                compressed,
                huffman,
                prepareMs,
            };
            this.pendingAudioSignature = this.pendingAudio.signature;

            this.showAudioDiagnostics({
                mode: 'select',
                fileName: file.name,
                strategy: compressed.strategy,
                originalBytes: file.size,
                processedBytes: bytes.length,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
                prepareMs,
            });

            this.logAudioCompression('select', {
                fileName: file.name,
                strategy: compressed.strategy,
                originalBytes: file.size,
                processedBytes: bytes.length,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
                prepareMs,
            });

            return this.pendingAudio;
        } catch (error) {
            console.error('Audio preparation failed:', error);
            this.pendingAudio = null;
            this.pendingAudioSignature = null;
            this.showError(this.inputError, 'Failed to compress selected audio');
            return null;
        }
    }

    handleJoin() {
        if (this.isJoining || this.isConnected) {
            return;
        }

        const username = this.usernameInput.value.trim();

        if (!username) {
            this.showError(this.joinError, 'Please enter a username');
            return;
        }

        if (username.length > 20) {
            this.showError(this.joinError, 'Username must be 20 characters or less');
            return;
        }

        this.isJoining = true;
        this.joinBtn.disabled = true;
        this.clearError(this.joinError);
        this.switchToChat();
        this.setComposerEnabled(false, 'Connecting to chat server...');
        this.joinChat(username);
    }

    joinChat(username) {
        this.username = username;

        if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
            this.ws.close();
        }

        // Determine backend URL
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const host = window.location.hostname;
        const port = 8080;
        const wsUrl = `${protocol}//${host}:${port}`;

        try {
            this.ws = new WebSocket(wsUrl);

            this.ws.onopen = () => {
                this.isConnected = true;
                this.isJoining = false;
                this.joinBtn.disabled = false;
                this.ws.send(`/name ${username}`);
                this.sendJoinMessage();
                this.setComposerEnabled(true);
                this.showToast(`Welcome, ${username}!`, 'success');
            };

            this.ws.onmessage = (event) => {
                this.handleMessage(event.data);
            };

            this.ws.onerror = (error) => {
                console.error('WebSocket error:', error);
                this.showError(this.inputError, 'Connection error. Check backend server on port 8080.');
                this.isConnected = false;
                this.isJoining = false;
                this.joinBtn.disabled = false;
                this.setComposerEnabled(false, 'Connecting to chat server...');
            };

            this.ws.onclose = () => {
                this.isConnected = false;
                this.isJoining = false;
                this.joinBtn.disabled = false;
                this.setComposerEnabled(false, 'Disconnected from server.');
                this.showToast('Disconnected from server', 'error');
            };
        } catch (error) {
            console.error('Failed to connect:', error);
            this.showError(this.inputError, 'Failed to connect to server');
            this.isJoining = false;
            this.joinBtn.disabled = false;
            this.setComposerEnabled(false, 'Connecting to chat server...');
        }
    }

    sendJoinMessage() {
        const payload = {
            type: 'chat',
            text: `${this.username} joined the chat`,
        };
        this.ws.send(JSON.stringify(payload));
    }

    handleSendMessage() {
        const message = this.messageInput.value.trim();

        if (!message) {
            this.showError(this.inputError, 'Cannot send empty message');
            return;
        }

        if (message.length > 1000) {
            this.showError(this.inputError, 'Message is too long (max 1000 characters)');
            return;
        }

        this.clearError(this.inputError);

        if (!this.isConnected) {
            this.showError(this.inputError, 'Not connected to server');
            return;
        }

        const payload = {
            type: 'chat',
            text: message,
        };

        this.ws.send(JSON.stringify(payload));
        this.messageInput.value = '';
        this.messageInput.focus();
    }

    async handleSendImage(file) {
        if (!this.isConnected) {
            this.showError(this.inputError, 'Not connected to server');
            return;
        }
        this.sendImageBtn.disabled = true;

        try {
            const fileSignature = this.getFileSignature(file);
            let prepared = this.pendingImage;

            if (!prepared || prepared.signature !== fileSignature) {
                prepared = await this.prepareSelectedImage(file);
            }

            if (!prepared) {
                return;
            }

            const { compressed, huffman, processedBytes, originalBytes } = prepared;
            const huffmanIntegrityOk = true;

            this.showImageDiagnostics({
                mode: 'send',
                fileName: file.name,
                originalBytes,
                processedBytes,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
            });

            this.logImageCompression('send', {
                fileName: file.name,
                originalBytes,
                processedBytes,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
            });

            const payload = {
                type: 'image',
                image: {
                    fileName: file.name,
                    mimeType: compressed.mimeType,
                    width: compressed.width,
                    height: compressed.height,
                    originalBytes,
                    processedBytes,
                    packedDataBase64: this.uint8ToBase64(huffman.packedBytes),
                    bitLength: huffman.bitLength,
                    codebook: huffman.codebook,
                },
            };

            this.ws.send(JSON.stringify(payload));
            this.showToast('Image sent', 'success');
        } catch (error) {
            console.error('Image send failed:', error);
            this.showError(this.inputError, 'Failed to compress/send image');
        } finally {
            this.sendImageBtn.disabled = false;
            this.imageInput.value = '';
            this.pendingImage = null;
            this.pendingImageSignature = null;
        }
    }

    async handleSendAudio(file) {
        if (!this.isConnected) {
            this.showError(this.inputError, 'Not connected to server');
            return;
        }

        this.sendAudioBtn.disabled = true;
        const sendStart = performance.now();

        try {
            const fileSignature = this.getFileSignature(file);
            let prepared = this.pendingAudio;

            if (!prepared || prepared.signature !== fileSignature) {
                prepared = await this.prepareSelectedAudio(file);
            }

            if (!prepared) {
                return;
            }

            const { compressed, huffman, processedBytes, originalBytes } = prepared;
            const huffmanIntegrityOk = true;

            const totalSendMs = Math.round(performance.now() - sendStart);
            const sentAtEpochMs = Date.now();

            this.showAudioDiagnostics({
                mode: 'send',
                fileName: file.name,
                strategy: compressed.strategy,
                originalBytes,
                processedBytes,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
                prepareMs: prepared.prepareMs,
                totalSendMs,
            });

            this.logAudioCompression('send', {
                fileName: file.name,
                strategy: compressed.strategy,
                originalBytes,
                processedBytes,
                huffmanBytes: huffman.packedBytes.length,
                huffmanIntegrityOk,
                prepareMs: prepared.prepareMs,
                totalSendMs,
            });

            const payload = {
                type: 'audio',
                audio: {
                    fileName: file.name,
                    mimeType: compressed.mimeType,
                    durationSeconds: compressed.durationSeconds,
                    sampleRate: compressed.sampleRate,
                    channels: compressed.channels,
                    strategy: compressed.strategy,
                    prepareMs: prepared.prepareMs,
                    totalSendMs,
                    sentAtEpochMs,
                    originalBytes,
                    processedBytes,
                    packedDataBase64: this.uint8ToBase64(huffman.packedBytes),
                    bitLength: huffman.bitLength,
                    codebook: huffman.codebook,
                },
            };

            this.ws.send(JSON.stringify(payload));
            this.showToast('Audio sent', 'success');
        } catch (error) {
            console.error('Audio send failed:', error);
            this.showError(this.inputError, 'Failed to compress/send audio');
        } finally {
            this.sendAudioBtn.disabled = false;
            this.audioInput.value = '';
            this.pendingAudio = null;
            this.pendingAudioSignature = null;
        }
    }

    async compressImage(file) {
        const imageEl = await this.loadImageElement(file);
        const maxDimension = 1080;
        const scale = Math.min(1, maxDimension / Math.max(imageEl.naturalWidth, imageEl.naturalHeight));
        const width = Math.max(1, Math.round(imageEl.naturalWidth * scale));
        const height = Math.max(1, Math.round(imageEl.naturalHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) {
            throw new Error('2D canvas context unavailable');
        }

        // Canvas re-encode keeps strong visual structure while discarding less-important details.
        ctx.drawImage(imageEl, 0, 0, width, height);

        const preferredType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const quality = preferredType === 'image/png' ? undefined : 0.72;
        const blob = await this.canvasToBlob(canvas, preferredType, quality);
        const fallbackBlob = preferredType === 'image/jpeg'
            ? blob
            : await this.canvasToBlob(canvas, 'image/jpeg', 0.72);

        const resultBlob = preferredType === 'image/png' && blob.size <= fallbackBlob.size ? blob : fallbackBlob;
        const mimeType = resultBlob.type || preferredType;
        const arrayBuffer = await resultBlob.arrayBuffer();

        return {
            mimeType,
            width,
            height,
            arrayBuffer,
        };
    }

    async compressAudio(file) {
        const originalBuffer = await file.arrayBuffer();
        const fallbackMimeType = file.type || 'audio/mpeg';
        const best = {
            arrayBuffer: originalBuffer,
            mimeType: fallbackMimeType,
            sampleRate: 0,
            channels: 0,
            durationSeconds: 0,
            strategy: 'passthrough',
        };

        const decoded = await this.decodeAudioFile(originalBuffer);
        if (!decoded) {
            return best;
        }

        const durationSeconds = Number(decoded.duration.toFixed(3));
        best.durationSeconds = durationSeconds;
        best.sampleRate = Math.round(decoded.sampleRate);
        best.channels = Math.max(1, Math.round(decoded.numberOfChannels));

        const optimized = this.encodeAudioBufferToWav(decoded, 16000, 1);
        if (optimized.arrayBuffer.byteLength < best.arrayBuffer.byteLength) {
            return {
                arrayBuffer: optimized.arrayBuffer,
                mimeType: 'audio/wav',
                sampleRate: optimized.sampleRate,
                channels: optimized.channels,
                durationSeconds,
                strategy: 'mono-16k-wav',
            };
        }

        return best;
    }

    async decodeAudioFile(arrayBuffer) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
            return null;
        }

        const audioContext = new AudioContextClass();
        try {
            const copy = arrayBuffer.slice(0);
            return await audioContext.decodeAudioData(copy);
        } catch {
            return null;
        } finally {
            await audioContext.close();
        }
    }

    encodeAudioBufferToWav(audioBuffer, targetSampleRate, targetChannels) {
        const sourceChannels = Math.max(1, audioBuffer.numberOfChannels);
        const durationSeconds = audioBuffer.duration || (audioBuffer.length / audioBuffer.sampleRate);
        const targetLength = Math.max(1, Math.round(durationSeconds * targetSampleRate));
        const channelData = [];

        if (targetChannels === 1) {
            const mixed = new Float32Array(targetLength);
            for (let sourceChannel = 0; sourceChannel < sourceChannels; sourceChannel += 1) {
                const resampled = this.resampleChannelData(audioBuffer.getChannelData(sourceChannel), audioBuffer.sampleRate, targetSampleRate, targetLength);
                for (let i = 0; i < targetLength; i += 1) {
                    mixed[i] += resampled[i];
                }
            }
            for (let i = 0; i < targetLength; i += 1) {
                mixed[i] /= sourceChannels;
            }
            channelData.push(mixed);
        } else {
            for (let channel = 0; channel < targetChannels; channel += 1) {
                const sourceChannelIndex = Math.min(channel, sourceChannels - 1);
                channelData.push(
                    this.resampleChannelData(
                        audioBuffer.getChannelData(sourceChannelIndex),
                        audioBuffer.sampleRate,
                        targetSampleRate,
                        targetLength
                    )
                );
            }
        }

        const arrayBuffer = this.buildWavArrayBuffer(channelData, targetSampleRate);
        return {
            arrayBuffer,
            sampleRate: targetSampleRate,
            channels: targetChannels,
        };
    }

    resampleChannelData(source, sourceRate, targetRate, targetLength) {
        const output = new Float32Array(targetLength);
        const ratio = sourceRate / targetRate;

        for (let i = 0; i < targetLength; i += 1) {
            const sourceIndex = i * ratio;
            const left = Math.floor(sourceIndex);
            const right = Math.min(left + 1, source.length - 1);
            const weight = sourceIndex - left;
            const leftValue = source[left] || 0;
            const rightValue = source[right] || 0;
            output[i] = leftValue + (rightValue - leftValue) * weight;
        }

        return output;
    }

    buildWavArrayBuffer(channelsData, sampleRate) {
        const channels = channelsData.length;
        const samples = channelsData[0].length;
        const bytesPerSample = 2;
        const blockAlign = channels * bytesPerSample;
        const byteRate = sampleRate * blockAlign;
        const dataSize = samples * blockAlign;
        const buffer = new ArrayBuffer(44 + dataSize);
        const view = new DataView(buffer);

        const writeString = (offset, value) => {
            for (let i = 0; i < value.length; i += 1) {
                view.setUint8(offset + i, value.charCodeAt(i));
            }
        };

        writeString(0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        writeString(8, 'WAVE');
        writeString(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, channels, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, byteRate, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true);
        writeString(36, 'data');
        view.setUint32(40, dataSize, true);

        let offset = 44;
        for (let i = 0; i < samples; i += 1) {
            for (let channel = 0; channel < channels; channel += 1) {
                const sample = Math.max(-1, Math.min(1, channelsData[channel][i]));
                view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
                offset += bytesPerSample;
            }
        }

        return buffer;
    }

    loadImageElement(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const image = new Image();
            image.onload = () => {
                URL.revokeObjectURL(url);
                resolve(image);
            };
            image.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Could not decode selected image'));
            };
            image.src = url;
        });
    }

    canvasToBlob(canvas, type, quality) {
        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (!blob) {
                    reject(new Error('Canvas conversion failed'));
                    return;
                }
                resolve(blob);
            }, type, quality);
        });
    }

    huffmanEncode(bytes) {
        const frequencies = new Array(256).fill(0);
        for (const byte of bytes) {
            frequencies[byte] += 1;
        }

        const nodes = [];
        for (let i = 0; i < 256; i += 1) {
            if (frequencies[i] > 0) {
                nodes.push({ symbol: i, freq: frequencies[i], left: null, right: null });
            }
        }

        if (nodes.length === 0) {
            return { packedBytes: new Uint8Array(), bitLength: 0, codebook: {} };
        }

        if (nodes.length === 1) {
            const only = nodes[0].symbol;
            const packedBytes = new Uint8Array(Math.ceil(bytes.length / 8));
            return {
                packedBytes,
                bitLength: bytes.length,
                codebook: { [String(only)]: '0' },
            };
        }

        while (nodes.length > 1) {
            nodes.sort((a, b) => a.freq - b.freq);
            const left = nodes.shift();
            const right = nodes.shift();
            nodes.push({
                symbol: null,
                freq: left.freq + right.freq,
                left,
                right,
            });
        }

        const root = nodes[0];
        const codebook = {};

        const walk = (node, code) => {
            if (node.symbol !== null) {
                codebook[String(node.symbol)] = code || '0';
                return;
            }
            walk(node.left, `${code}0`);
            walk(node.right, `${code}1`);
        };

        walk(root, '');

        const bits = [];
        for (const byte of bytes) {
            bits.push(codebook[String(byte)]);
        }
        const bitString = bits.join('');
        const bitLength = bitString.length;
        const byteLength = Math.ceil(bitLength / 8);
        const packedBytes = new Uint8Array(byteLength);

        for (let i = 0; i < bitLength; i += 1) {
            if (bitString[i] === '1') {
                const byteIndex = Math.floor(i / 8);
                const bitIndex = 7 - (i % 8);
                packedBytes[byteIndex] |= (1 << bitIndex);
            }
        }

        return { packedBytes, bitLength, codebook };
    }

    huffmanDecode(packedBytes, bitLength, codebook) {
        const reverse = {};
        for (const [symbol, code] of Object.entries(codebook)) {
            reverse[code] = Number(symbol);
        }

        let bits = '';
        for (const value of packedBytes) {
            bits += value.toString(2).padStart(8, '0');
        }
        bits = bits.slice(0, bitLength);

        const output = [];
        let cursor = '';

        for (const bit of bits) {
            cursor += bit;
            if (Object.prototype.hasOwnProperty.call(reverse, cursor)) {
                output.push(reverse[cursor]);
                cursor = '';
            }
        }

        if (cursor.length > 0) {
            throw new Error('Invalid Huffman payload: dangling bits');
        }

        return new Uint8Array(output);
    }

    uint8ToBase64(bytes) {
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
            const chunk = bytes.subarray(i, i + chunkSize);
            binary += String.fromCharCode(...chunk);
        }
        return btoa(binary);
    }

    base64ToUint8(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    handleMessage(data) {
        const message = this.parseIncomingMessage(data);
        if (!message) {
            return;
        }
        if (!this.shouldDisplayMessage(message)) {
            return;
        }
        this.displayMessage(message);
    }

    shouldDisplayMessage(message) {
        const now = Date.now();
        const imageKey = message.type === 'image' && message.image
            ? `${message.image.fileName || 'image'}|${message.image.bitLength || 0}`
            : '';
        const audioKey = message.type === 'audio' && message.audio
            ? `${message.audio.fileName || 'audio'}|${message.audio.bitLength || 0}`
            : '';
        const key = `${message.sender}|${message.content || ''}|${imageKey}|${audioKey}`;
        const lastSeen = this.recentMessageKeys.get(key);

        if (typeof lastSeen === 'number' && now - lastSeen < 1500) {
            return false;
        }

        this.recentMessageKeys.set(key, now);

        // Keep the map bounded.
        for (const [msgKey, ts] of this.recentMessageKeys) {
            if (now - ts > 10000) {
                this.recentMessageKeys.delete(msgKey);
            }
        }

        return true;
    }

    parseIncomingMessage(rawData) {
        const text = String(rawData ?? '').trim();
        if (!text) {
            return null;
        }

        // Preferred payload from backend: text => { sender, content } or image => { sender, type: 'image', image }
        try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed.sender === 'string' && typeof parsed.content === 'string') {
                return parsed;
            }
            if (
                parsed &&
                typeof parsed.sender === 'string' &&
                parsed.type === 'image' &&
                parsed.image &&
                typeof parsed.image.mimeType === 'string' &&
                typeof parsed.image.packedDataBase64 === 'string' &&
                typeof parsed.image.bitLength === 'number' &&
                parsed.image.codebook &&
                typeof parsed.image.codebook === 'object'
            ) {
                return parsed;
            }
            if (
                parsed &&
                typeof parsed.sender === 'string' &&
                parsed.type === 'audio' &&
                parsed.audio &&
                typeof parsed.audio.mimeType === 'string' &&
                typeof parsed.audio.packedDataBase64 === 'string' &&
                typeof parsed.audio.bitLength === 'number' &&
                parsed.audio.codebook &&
                typeof parsed.audio.codebook === 'object'
            ) {
                return parsed;
            }
        } catch {
            // Backend may still send plain-text messages; handled below.
        }

        // Legacy plain-text payloads: "name: message"
        const colonIndex = text.indexOf(':');
        if (colonIndex > 0) {
            const sender = text.slice(0, colonIndex).trim();
            const content = text.slice(colonIndex + 1).trim();
            if (sender && content) {
                return { sender, content };
            }
        }

        // System/server info lines without sender prefix
        const connectedPrefix = 'Connected to chat room as ';
        if (text.startsWith(connectedPrefix)) {
            const assigned = text.slice(connectedPrefix.length).trim();
            if (assigned) {
                this.serverAssignedName = assigned;
            }
        }

        return {
            sender: 'system',
            content: text,
        };
    }

    displayMessage(message) {
        const messageEl = document.createElement('div');
        messageEl.className = 'message';

        // Check if it's the user's own message
        if (message.sender === this.username || message.sender === this.serverAssignedName) {
            messageEl.classList.add('own');
        }

        // Check if it's from Gemini
        if (message.sender === 'gemini') {
            messageEl.classList.add('gemini');
        }

        const isOwnMessage = message.sender === this.username || message.sender === this.serverAssignedName;
        const senderDisplay = isOwnMessage ? 'You' : message.sender;

        const timestamp = this.getCurrentTime();

        if (message.type === 'image' && message.image) {
            this.displayImageMessage(messageEl, senderDisplay, timestamp, message.image);
            this.messagesContainer.appendChild(messageEl);
            this.scrollToBottom();
            return;
        }

        if (message.type === 'audio' && message.audio) {
            this.displayAudioMessage(messageEl, senderDisplay, timestamp, message.audio);
            this.messagesContainer.appendChild(messageEl);
            this.scrollToBottom();
            return;
        }

        messageEl.innerHTML = `
            <div class="message-content">
                <div class="message-sender">${this.escapeHtml(senderDisplay)}</div>
                <div>${this.escapeHtml(message.content)}</div>
                <div class="message-time">${timestamp}</div>
            </div>
        `;

        this.messagesContainer.appendChild(messageEl);
        this.scrollToBottom();
    }

    displayImageMessage(messageEl, senderDisplay, timestamp, imagePayload) {
        try {
            const packedBytes = this.base64ToUint8(imagePayload.packedDataBase64);
            const decodedBytes = this.huffmanDecode(packedBytes, imagePayload.bitLength, imagePayload.codebook);
            const blob = new Blob([decodedBytes], { type: imagePayload.mimeType || 'image/jpeg' });
            const objectUrl = URL.createObjectURL(blob);

            const processedBytes = Number(imagePayload.processedBytes || decodedBytes.length);
            const originalBytes = Number(imagePayload.originalBytes || processedBytes);
            const huffmanIntegrityOk = processedBytes === decodedBytes.length;
            const lossyReduction = this.getReductionPercent(originalBytes, processedBytes);
            const huffmanReduction = this.getReductionPercent(processedBytes, packedBytes.length);
            const totalReduction = this.getReductionPercent(originalBytes, packedBytes.length);

            const compressionInfo = `${this.formatBytes(originalBytes)} -> ${this.formatBytes(processedBytes)} -> ${this.formatBytes(packedBytes.length)}`;
            const qualityInfo = `Lossy reduction: ${lossyReduction}% | Huffman reduction: ${huffmanReduction}% | Total: ${totalReduction}%`;
            const integrityInfo = huffmanIntegrityOk ? 'Decode integrity: OK' : 'Decode integrity: SIZE MISMATCH';

            messageEl.innerHTML = `
                <div class="message-content image-message-content">
                    <div class="message-sender">${this.escapeHtml(senderDisplay)}</div>
                    <img class="chat-image" alt="Shared image" src="${objectUrl}">
                    <div class="image-meta">${this.escapeHtml(imagePayload.fileName || 'image')}</div>
                    <div class="image-meta">${this.escapeHtml(compressionInfo)}</div>
                    <div class="image-meta">${this.escapeHtml(qualityInfo)}</div>
                    <div class="image-meta">${this.escapeHtml(integrityInfo)}</div>
                    <div class="message-time">${timestamp}</div>
                </div>
            `;

            this.showImageDiagnostics({
                mode: 'receive',
                fileName: imagePayload.fileName || 'image',
                originalBytes,
                processedBytes,
                huffmanBytes: packedBytes.length,
                huffmanIntegrityOk,
            });

            const img = messageEl.querySelector('.chat-image');
            if (img) {
                img.addEventListener('load', () => {
                    URL.revokeObjectURL(objectUrl);
                }, { once: true });
                img.addEventListener('error', () => {
                    URL.revokeObjectURL(objectUrl);
                }, { once: true });
            }
        } catch (error) {
            const errorText = error instanceof Error ? error.message : 'Unknown image decode error';
            messageEl.innerHTML = `
                <div class="message-content image-message-content">
                    <div class="message-sender">${this.escapeHtml(senderDisplay)}</div>
                    <div class="image-meta">Image decode failed: ${this.escapeHtml(errorText)}</div>
                    <div class="message-time">${timestamp}</div>
                </div>
            `;
            this.showImageDiagnostics({
                mode: 'receive',
                fileName: imagePayload.fileName || 'image',
                error: errorText,
            });
        }
    }

    displayAudioMessage(messageEl, senderDisplay, timestamp, audioPayload) {
        try {
            const packedBytes = this.base64ToUint8(audioPayload.packedDataBase64);
            const decodedBytes = this.huffmanDecode(packedBytes, audioPayload.bitLength, audioPayload.codebook);
            const blob = new Blob([decodedBytes], { type: audioPayload.mimeType || 'audio/wav' });
            const objectUrl = URL.createObjectURL(blob);

            const processedBytes = Number(audioPayload.processedBytes || decodedBytes.length);
            const originalBytes = Number(audioPayload.originalBytes || processedBytes);
            const huffmanIntegrityOk = processedBytes === decodedBytes.length;
            const lossyReduction = this.getReductionPercent(originalBytes, processedBytes);
            const huffmanReduction = this.getReductionPercent(processedBytes, packedBytes.length);
            const totalReduction = this.getReductionPercent(originalBytes, packedBytes.length);
            const durationLabel = Number(audioPayload.durationSeconds || 0).toFixed(2);
            const prepareMs = Number(audioPayload.prepareMs || 0);
            const totalSendMs = Number(audioPayload.totalSendMs || 0);
            const transferMs = Number(audioPayload.sentAtEpochMs || 0) > 0
                ? Math.max(0, Date.now() - Number(audioPayload.sentAtEpochMs))
                : 0;

            const compressionInfo = `${this.formatBytes(originalBytes)} -> ${this.formatBytes(processedBytes)} -> ${this.formatBytes(packedBytes.length)}`;
            const qualityInfo = `Lossy reduction: ${lossyReduction}% | Huffman reduction: ${huffmanReduction}% | Total: ${totalReduction}%`;
            const strategyInfo = `Strategy: ${audioPayload.strategy || 'passthrough'} | Duration: ${durationLabel}s`;
            const timingInfo = `Prepare: ${prepareMs}ms | Send path: ${totalSendMs}ms${transferMs > 0 ? ` | Transfer: ${transferMs}ms` : ''}`;
            const integrityInfo = huffmanIntegrityOk ? 'Decode integrity: OK' : 'Decode integrity: SIZE MISMATCH';

            messageEl.innerHTML = `
                <div class="message-content image-message-content">
                    <div class="message-sender">${this.escapeHtml(senderDisplay)}</div>
                    <audio class="chat-audio" controls preload="metadata" src="${objectUrl}"></audio>
                    <div class="audio-meta">${this.escapeHtml(audioPayload.fileName || 'audio')}</div>
                    <div class="audio-meta">${this.escapeHtml(strategyInfo)}</div>
                    <div class="audio-meta">${this.escapeHtml(timingInfo)}</div>
                    <div class="audio-meta">${this.escapeHtml(compressionInfo)}</div>
                    <div class="audio-meta">${this.escapeHtml(qualityInfo)}</div>
                    <div class="audio-meta">${this.escapeHtml(integrityInfo)}</div>
                    <div class="message-time">${timestamp}</div>
                </div>
            `;

            this.showAudioDiagnostics({
                mode: 'receive',
                fileName: audioPayload.fileName || 'audio',
                strategy: audioPayload.strategy || 'passthrough',
                originalBytes,
                processedBytes,
                huffmanBytes: packedBytes.length,
                huffmanIntegrityOk,
                prepareMs,
                totalSendMs,
                transferMs,
            });

            const audio = messageEl.querySelector('.chat-audio');
            if (audio) {
                const revoke = () => URL.revokeObjectURL(objectUrl);
                audio.addEventListener('ended', revoke, { once: true });
                audio.addEventListener('error', revoke, { once: true });
            }
        } catch (error) {
            const errorText = error instanceof Error ? error.message : 'Unknown audio decode error';
            messageEl.innerHTML = `
                <div class="message-content image-message-content">
                    <div class="message-sender">${this.escapeHtml(senderDisplay)}</div>
                    <div class="audio-meta">Audio decode failed: ${this.escapeHtml(errorText)}</div>
                    <div class="message-time">${timestamp}</div>
                </div>
            `;
            this.showAudioDiagnostics({
                mode: 'receive',
                fileName: audioPayload.fileName || 'audio',
                strategy: audioPayload.strategy || 'passthrough',
                error: errorText,
            });
        }
    }

    showImageDiagnostics({ mode, fileName, originalBytes, processedBytes, huffmanBytes, huffmanIntegrityOk, error }) {
        if (!this.imageDiagnostics) {
            return;
        }

        if (error) {
            this.imageDiagnostics.className = 'image-diagnostics show error';
            this.imageDiagnostics.textContent = `Image ${mode} error (${fileName}): ${error}`;
            return;
        }

        const lossyReduction = this.getReductionPercent(originalBytes, processedBytes);
        const huffmanReduction = this.getReductionPercent(processedBytes, huffmanBytes);
        const totalReduction = this.getReductionPercent(originalBytes, huffmanBytes);
        const status = huffmanIntegrityOk ? 'Huffman integrity: OK' : 'Huffman integrity: FAILED';

        this.imageDiagnostics.className = `image-diagnostics show ${huffmanIntegrityOk ? 'ok' : 'warn'}`;
        this.imageDiagnostics.textContent = [
            `Last image ${mode}: ${fileName}`,
            `Sizes: ${this.formatBytes(originalBytes)} -> ${this.formatBytes(processedBytes)} -> ${this.formatBytes(huffmanBytes)}`,
            `Data reduction: lossy ${lossyReduction}% | Huffman ${huffmanReduction}% | total ${totalReduction}%`,
            status,
        ].join('\n');
    }

    showAudioDiagnostics({ mode, fileName, strategy, originalBytes, processedBytes, huffmanBytes, huffmanIntegrityOk, prepareMs, totalSendMs, transferMs, error }) {
        if (!this.audioDiagnostics) {
            return;
        }

        if (error) {
            this.audioDiagnostics.className = 'audio-diagnostics show error';
            this.audioDiagnostics.textContent = `Audio ${mode} error (${fileName}): ${error}`;
            return;
        }

        const lossyReduction = this.getReductionPercent(originalBytes, processedBytes);
        const huffmanReduction = this.getReductionPercent(processedBytes, huffmanBytes);
        const totalReduction = this.getReductionPercent(originalBytes, huffmanBytes);
        const status = huffmanIntegrityOk ? 'Huffman integrity: OK' : 'Huffman integrity: FAILED';

        this.audioDiagnostics.className = `audio-diagnostics show ${huffmanIntegrityOk ? 'ok' : 'warn'}`;
        this.audioDiagnostics.textContent = [
            `Last audio ${mode}: ${fileName}`,
            `Strategy: ${strategy || 'passthrough'}`,
            `Timing: prepare ${Number(prepareMs || 0)}ms | send ${Number(totalSendMs || 0)}ms${transferMs ? ` | transfer ${Number(transferMs || 0)}ms` : ''}`,
            `Sizes: ${this.formatBytes(originalBytes)} -> ${this.formatBytes(processedBytes)} -> ${this.formatBytes(huffmanBytes)}`,
            `Data reduction: lossy ${lossyReduction}% | Huffman ${huffmanReduction}% | total ${totalReduction}%`,
            status,
        ].join('\n');
    }

    formatBytes(bytes) {
        const value = Number(bytes || 0);
        if (value < 1024) {
            return `${value} B`;
        }
        if (value < 1024 * 1024) {
            return `${(value / 1024).toFixed(1)} KB`;
        }
        return `${(value / (1024 * 1024)).toFixed(2)} MB`;
    }

    getReductionPercent(beforeBytes, afterBytes) {
        const before = Number(beforeBytes || 0);
        const after = Number(afterBytes || 0);
        if (before <= 0) {
            return 0;
        }
        return Math.round(((before - after) / before) * 100);
    }

    uint8ArraysEqual(a, b) {
        if (a.length !== b.length) {
            return false;
        }
        for (let i = 0; i < a.length; i += 1) {
            if (a[i] !== b[i]) {
                return false;
            }
        }
        return true;
    }

    scrollToBottom() {
        this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    }

    getCurrentTime() {
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        return `${hours}:${minutes}`;
    }

    switchToChat() {
        this.joinScreen.classList.remove('active');
        this.chatScreen.classList.add('active');
        this.userDisplay.textContent = `@${this.username}`;
        this.messageInput.focus();
    }

    switchToJoin() {
        this.chatScreen.classList.remove('active');
        this.joinScreen.classList.add('active');
        this.messagesContainer.innerHTML = `
            <div class="welcome-message">
                <p>👋 Welcome to ChatRoom!</p>
                <p>Tip: Type <strong>@gemini</strong> or <strong>/gemini</strong> followed by your message to chat with Gemini AI</p>
            </div>
        `;
        this.usernameInput.value = '';
        this.usernameInput.focus();
    }

    setComposerEnabled(enabled, placeholderText) {
        this.messageInput.disabled = !enabled;
        this.sendBtn.disabled = !enabled;
        this.sendImageBtn.disabled = !enabled;
        this.imageInput.disabled = !enabled;
        this.sendAudioBtn.disabled = !enabled;
        this.audioInput.disabled = !enabled;
        if (placeholderText) {
            this.messageInput.placeholder = placeholderText;
            return;
        }
        this.messageInput.placeholder = 'Type a message... (or @gemini for AI chat)';
    }

    handleLeave() {
        if (this.ws) {
            this.ws.close();
        }
        this.username = null;
        this.isConnected = false;
        this.isJoining = false;
        this.joinBtn.disabled = false;
        this.recentMessageKeys.clear();
        this.pendingImage = null;
        this.pendingImageSignature = null;
        this.pendingAudio = null;
        this.pendingAudioSignature = null;
        this.switchToJoin();
        this.showToast('Left the chat', 'info');
    }

    showError(element, message) {
        element.textContent = message;
        element.classList.add('show');
        setTimeout(() => {
            element.classList.remove('show');
        }, 5000);
    }

    clearError(element) {
        element.textContent = '';
        element.classList.remove('show');
    }

    showToast(message, type = 'info') {
        this.toast.textContent = message;
        this.toast.className = `toast show ${type}`;

        setTimeout(() => {
            this.toast.classList.remove('show');
        }, 3000);
    }

    escapeHtml(text) {
        const map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;',
        };
        return text.replace(/[&<>"']/g, (m) => map[m]);
    }
}

// Initialize the app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new ChatApp();
});
