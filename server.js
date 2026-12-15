const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const planetIds = new Set(["home", "northwest", "northeast", "southwest", "southeast"]);
const planetPageEntries = {
  home: ["planet-home.html", "text/html; charset=utf-8"],
  northwest: ["planet-northwest.html", "text/html; charset=utf-8"],
  northeast: ["planet-northeast.html", "text/html; charset=utf-8"],
  southwest: ["planet-southwest.html", "text/html; charset=utf-8"],
  southeast: ["planet-southeast.html", "text/html; charset=utf-8"],
};
const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/main": ["main.html", "text/html; charset=utf-8"],
  "/planet-home.html": planetPageEntries.home,
  "/planet-northwest.html": planetPageEntries.northwest,
  "/planet-northeast.html": planetPageEntries.northeast,
  "/planet-southwest.html": planetPageEntries.southwest,
  "/planet-southeast.html": planetPageEntries.southeast,
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/Exercise5_Part1.mp4": ["Exercise5_Part1.mp4", "video/mp4"],
  "/Stars.jpg": ["Stars.jpg", "image/jpeg"],
  "/Art_101_Background.png": ["Art_101_Background.png", "image/png"],
  "/Art_101_Land.png": ["Art_101_Land.png", "image/png"],
  "/Bins.png": ["Bins.png", "image/png"],
  "/Can.png": ["Can.png", "image/png"],
  "/Seed.png": ["Seed.png", "image/png"],
  "/Flower.png": ["Flower.png", "image/png"],
  "/Jar.png": ["Jar.png", "image/png"],
  "/Paper.png": ["Paper.png", "image/png"],
  "/Art_101_Planet.png": ["Art_101_Planet.png", "image/png"],
  "/Art_101_Planet_2.png": ["Art_101_Planet_2.png", "image/png"],
  "/Stars.png": ["Stars.png", "image/png"],
  "/Stars_2.png": ["Stars_2.png", "image/png"],
  "/Stars_3.png": ["Stars_3.png", "image/png"],
  "/Stars_Shine.png": ["Stars_Shine.png", "image/png"],
  "/Wrapper.png": ["Wrapper.png", "image/png"],
};
const planetPages = new Map(Object.entries(planetPageEntries));
const maxAvatarDataUrlLength = 30000;
const avatarDataUrlPattern = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

const server = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, "http://localhost");
  const entry = files[requestUrl.pathname] ||
    (requestUrl.pathname === "/planet" ? planetPages.get(requestUrl.searchParams.get("planet")) : null);
  if (!entry) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  fs.readFile(path.join(ROOT, entry[0]), (error, content) => {
    if (error) {
      console.error(`Unable to read ${entry[0]}:`, error);
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Unable to load the page");
      return;
    }

    const headers = {
      "Content-Type": entry[1],
      "Cache-Control": entry[1].startsWith("image/") ? "public, max-age=3600" : "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (entry[1] === "video/mp4") {
      headers["Accept-Ranges"] = "bytes";
      if (request.headers.range) {
        const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
        if (!range || (range[1] === "" && range[2] === "")) {
          response.writeHead(416, { "Content-Range": `bytes */${content.length}` });
          response.end();
          return;
        }

        const start = range[1] === ""
          ? Math.max(0, content.length - Number(range[2]))
          : Number(range[1]);
        const requestedEnd = range[2] === "" ? content.length - 1 : Number(range[2]);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) ||
            start < 0 || start >= content.length || requestedEnd < start) {
          response.writeHead(416, { "Content-Range": `bytes */${content.length}` });
          response.end();
          return;
        }

        const end = Math.min(requestedEnd, content.length - 1);
        response.writeHead(206, {
          ...headers,
          "Content-Range": `bytes ${start}-${end}/${content.length}`,
          "Content-Length": end - start + 1,
        });
        response.end(content.subarray(start, end + 1));
        return;
      }
      headers["Content-Length"] = content.length;
    }

    response.writeHead(200, headers);
    response.end(content);
  });
});

const sockets = new Map();
const mainDisplays = new Set();
const participantAvatars = new Map();
const participantLocations = new Map();
const webSockets = new WebSocketServer({ server, maxPayload: 32768 });
let nextRecipient = 0;

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function broadcast(message, exceptId, secondExceptId) {
  for (const [id, socket] of sockets) {
    if (id !== exceptId && id !== secondExceptId) send(socket, message);
  }
}

function sendToMainDisplays(message) {
  for (const [id, socket] of sockets) {
    if (mainDisplays.has(id)) send(socket, message);
  }
}

function isUnit(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function validPoint(point) {
  return point && isUnit(point.x) && isUnit(point.y);
}

function validAvatarDataUrl(value) {
  return typeof value === "string" &&
    value.length <= maxAvatarDataUrlLength &&
    avatarDataUrlPattern.test(value);
}

function handleMessage(id, socket, message) {
  if (!message || typeof message !== "object") return;

  if (message.type === "avatar") {
    if (mainDisplays.has(id) || !validAvatarDataUrl(message.data)) {
      console.warn("Ignored invalid participant character image.");
      return;
    }
    participantAvatars.set(id, message.data);
    sendToMainDisplays({ type: "avatar", participantId: id, data: message.data });
    return;
  }

  if (message.type === "location") {
    if (mainDisplays.has(id) ||
        (message.planetId !== null && !planetIds.has(message.planetId))) {
      console.warn("Ignored invalid participant planet location.");
      return;
    }
    if (message.planetId === null) participantLocations.delete(id);
    else participantLocations.set(id, message.planetId);
    sendToMainDisplays({ type: "location", participantId: id, planetId: message.planetId });
    return;
  }

  if (message.type === "part" && validPoint(message)) {
    const contactId = typeof message.contactId === "string" && message.contactId.length <= 80
      ? message.contactId
      : "default";
    sendToMainDisplays({ type: "part", contactId: `${id}:${contactId}`, x: message.x, y: message.y });
    return;
  }

  if (message.type === "part-end") {
    const contactId = typeof message.contactId === "string" && message.contactId.length <= 80
      ? message.contactId
      : "default";
    sendToMainDisplays({ type: "part-end", contactId: `${id}:${contactId}` });
    return;
  }

  if (message.type === "trail" && Array.isArray(message.points) &&
      message.points.length > 0 && message.points.length <= 24 &&
      message.points.every(validPoint)) {
    broadcast({ type: "trail", points: message.points }, id);
    return;
  }

  if (message.type !== "star-transfer" || !validPoint(message) ||
      typeof message.transferId !== "string" || message.transferId.length > 80 ||
      !["left", "right", "top", "bottom"].includes(message.side)) return;

  const recipients = [...sockets.entries()].filter(
    ([recipientId, recipientSocket]) =>
      recipientId !== id && recipientSocket.readyState === WebSocket.OPEN,
  );
  if (recipients.length === 0) {
    send(socket, { type: "transfer-result", transferId: message.transferId, sent: false });
    return;
  }

  const [recipientId, recipientSocket] = recipients[nextRecipient % recipients.length];
  nextRecipient += 1;
  send(recipientSocket, {
    type: "star-arrival",
    side: message.side,
  });
  send(socket, {
    type: "transfer-result",
    transferId: message.transferId,
    sent: true,
  });
  broadcast({ type: "star-transferred" }, id, recipientId);
}

webSockets.on("connection", (socket, request) => {
  const id = randomUUID();
  sockets.set(id, socket);
  const isMain = new URL(request.url, "http://localhost").searchParams.get("view") === "main";
  if (isMain) {
    mainDisplays.add(id);
    for (const [participantId, data] of participantAvatars) {
      send(socket, { type: "avatar", participantId, data });
    }
    for (const [participantId, planetId] of participantLocations) {
      send(socket, { type: "location", participantId, planetId });
    }
  }
  send(socket, { type: "welcome", id, participants: sockets.size });
  broadcast({ type: "participants", count: sockets.size });

  socket.on("message", (data) => {
    try {
      handleMessage(id, socket, JSON.parse(data.toString()));
    } catch (error) {
      if (error instanceof SyntaxError) {
        console.warn("Ignored malformed participant message.");
        return;
      }
      console.error("Unable to handle participant message:", error);
    }
  });

  socket.on("close", () => {
    const hadAvatar = participantAvatars.delete(id);
    const hadLocation = participantLocations.delete(id);
    sockets.delete(id);
    mainDisplays.delete(id);
    if (hadAvatar) sendToMainDisplays({ type: "avatar-remove", participantId: id });
    if (hadLocation) sendToMainDisplays({ type: "location-remove", participantId: id });
    broadcast({ type: "participants", count: sockets.size });
  });

  socket.on("error", (error) => {
    console.error("Participant connection error:", error.message);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Lumen Tide is flowing at http://localhost:${PORT}`);
});
