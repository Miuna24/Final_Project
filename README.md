# Lumen Tide

Install dependencies with `npm install`, then start the app with `npm start`.

Open `http://localhost:3000` on participant devices and `http://localhost:3000/main` on the shared display.

To invite participants on the same Wi-Fi network, share the host computer's local IP address with port `3000` (for example, `http://192.168.1.20:3000`). Participant touches, water parting, and stars are shared live. The main display intensifies and shifts color as activity increases.

Each visit to the participant page, including after a refresh, opens the character canvas. The previous drawing is loaded so participants can add to it or clear it and start again. The character stays hidden until they part the water, then appears over their touch rings on their device and on the shared display.

Participants can hover over a planet or part the water above it to reveal its Visit button and open its own HTML page (for example, `/planet-home.html`). Their saved character appears on that planet in the shared display while they are visiting; returning to the star scene or disconnecting clears their location.

On the shared display, click or tap once to enable audio, as required by browser autoplay policies. A soft ambient tone responds to participant activity.
