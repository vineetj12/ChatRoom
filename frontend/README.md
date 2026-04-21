# ChatRoom - Real-time Chat Application UI

A responsive, real-time chat application UI built with **HTML, CSS, and JavaScript**. Users can join the chat, send messages to other users, and interact with Gemini AI.

## Features

✨ **Key Features:**
- 🚀 Real-time messaging with WebSocket
- 🤖 Gemini AI integration (use `@gemini` or `/gemini` prefix)
- 👥 Multiple users in single chat room
- 📱 Fully responsive design (mobile, tablet, desktop)
- 🎨 Beautiful gradient UI with dark mode support
- ⚡ Fast and lightweight (HTML/CSS/JS only)
- 🔐 XSS protection with HTML escaping
- 💬 Message timestamps
- 🎯 User badges and identifiers

## Project Structure

```
frontend/
├── index.html          # Main HTML structure
├── styles.css          # Complete responsive styling
├── app.js              # WebSocket logic and chat functionality
└── README.md           # This file
```

## Getting Started

### Prerequisites
- A running backend server on `localhost:8080` (WebSocket)
- Modern web browser with WebSocket support

### Installation

1. **Open the application:**
   ```bash
   # Simply open index.html in a browser
   # Or use a local server:
   npx http-server
   # Then visit http://localhost:8080
   ```

2. **Access the chat:**
   - Open `index.html` in your browser
   - Enter your username (max 20 characters)
   - Click "Join Chat"

## Usage

### Basic Chat
1. Type your message in the input field
2. Press Enter or click the Send button
3. Your message appears in blue on the right side

### Chat with Gemini AI
Start your message with `@gemini` or `/gemini`:
```
@gemini What is the capital of France?
/gemini Tell me a joke
```

Gemini's responses appear in purple on the left side.

### Leave Chat
Click the "Leave" button in the top right to disconnect and return to the join screen.

## Design Features

### Responsive Breakpoints
- **Desktop** (≥768px): Full layout with side message bubbles
- **Tablet** (481px-767px): Adjusted spacing and font sizes
- **Mobile** (≤480px): Single column with optimized touch targets

### Color Scheme
| Element | Color |
|---------|-------|
| Primary | `#6366f1` (Indigo) |
| Gemini | `#8b5cf6` (Purple) |
| Success | `#10b981` (Green) |
| Error | `#ef4444` (Red) |
| Background | Gradient (Blue-Purple) |

### Dark Mode
Automatically detects system preference via `prefers-color-scheme`

## Message Format

Messages are sent as JSON over WebSocket:
```json
{
  "type": "chat",
  "text": "Your message here"
}
```

Expected response format:
```json
{
  "sender": "username",
  "content": "message content"
}
```

## Browser Compatibility

- ✅ Chrome/Edge (88+)
- ✅ Firefox (85+)
- ✅ Safari (14+)
- ✅ Opera (74+)
- ✅ Mobile browsers (iOS Safari, Chrome Mobile)

## Accessibility

- ARIA labels for all interactive elements
- Keyboard navigation support (Tab, Enter)
- High contrast with dark mode support
- Semantic HTML structure
- Font sizes meet WCAG standards

## Security

- ✅ XSS protection with HTML entity escaping
- ✅ Input validation (length limits)
- ✅ Safe JSON parsing
- ✅ CSRF protection (WebSocket origin checks)

## API Integration Notes

### Backend Requirements

Your backend should:
1. **Listen on WebSocket:** `ws://localhost:8080`
2. **Parse incoming messages** as JSON with `type` and `text` fields
3. **Broadcast messages** to all connected clients with format: `{ sender: string, content: string }`
4. **Handle Gemini prompts:** Check if message starts with `@gemini` or `/gemini`
5. **Call Gemini API** and return response with sender as `"gemini"`

### Example Backend Response
```javascript
// When user sends: "@gemini What is 2+2?"
{
  "sender": "gemini",
  "content": "2 + 2 = 4"
}
```

## Troubleshooting

### Can't connect to server?
- Ensure backend is running on `localhost:8080`
- Check browser console (F12) for WebSocket errors
- Verify firewall isn't blocking port 8080

### Messages not appearing?
- Check that backend broadcasts messages to all clients
- Verify message format: `{ sender: string, content: string }`
- Check console for JSON parsing errors

### Gemini not responding?
- Verify `GEMINI_API_KEY` is set in backend `.env`
- Check that message starts with `@gemini` or `/gemini`
- Monitor backend logs for API errors

## Performance Tips

- Keep messages under 1000 characters
- The UI supports 1000+ messages smoothly
- Uses CSS animations for smooth scrolling
- Lazy loads messages (can add virtual scrolling for huge chat histories)

## Future Enhancements

- 💾 Message persistence in database
- 👤 User profiles and avatars
- 🔔 Desktop notifications
- 🎞️ Image sharing
- 📍 Typing indicators
- 🤐 Private messages
- 🏷️ Message reactions
- 📜 Message history pagination

## License

MIT License - Feel free to use and modify!

## Support

For issues or questions, check the console (F12) for debugging info and ensure your backend WebSocket server is properly configured.
