# Lumen Tide

Install dependencies with `npm install`, then start the app with `npm start`.

Open `http://localhost:3000` on participant devices and `http://localhost:3000/main` on the shared display.

To invite participants on the same Wi-Fi network, share the host computer's local IP address with port `3000` (for example, `http://192.168.1.20:3000`). Participant touches, water parting, and stars are shared live. The main display intensifies and shifts color as activity increases.

Each visit to the participant page, including after a refresh, opens the character canvas. The previous drawing is loaded so participants can add to it or clear it and start again. The character stays hidden until they part the water, then appears over their touch rings on their device and on the shared display.

On the shared display, click or tap once to enable audio, as required by browser autoplay policies. A soft ambient tone swells with the shared current, with piano-like notes following the glowing strands while they move and fading when they settle.
