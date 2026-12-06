
const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  pingInterval: 25000,
  pingTimeout: 20000
});

app.use(express.static(path.join(__dirname, "public")));

const W = 180;
const H = 90;
const TILE = 32;

const clamp = (n, min, max) =>
  Math.max(min, Math.min(max, n));

const world = Array.from({ length: H }, (_, y) =>
  Array.from({ length: W }, (_, x) => {
    const surface = Math.floor(
      15 +
      Math.sin(x * 0.11) * 3 +
      Math.sin(x * 0.037) * 4
    );

    if (y < surface) return 0;
    if (y === surface) return 1;
    if (y < surface + 5) {
      return Math.random() < 0.12 ? 3 : 2;
    }
    if (y >= H - 2) return 5;

    const r = Math.random();
    return r < 0.035 ? 4 : r < 0.10 ? 3 : 2;
  })
);

const players = {};
const drops = [];
const structures = {};

io.on("connection", socket => {
  console.log("Player connected:", socket.id);

  socket.on("join", name => {
    if (players[socket.id]) return;

    const player = {
      id: socket.id,
      name: String(name || "Wanderer")
        .trim()
        .slice(0, 16) || "Wanderer",
      x: 120 + Math.random() * 100,
      y: 220,
      vx: 0,
      vy: 0,
      facing: 1,
      color: [
        "#7bdff2",
        "#f7aef8",
        "#b2f7a1",
        "#ffd670"
      ][Math.floor(Math.random() * 4)]
    };

    players[socket.id] = player;

    socket.emit("init", {
      id: socket.id,
      world,
      players,
      drops,
      structures,
      W,
      H
    });

    socket.broadcast.emit("playerJoin", player);

    console.log("Player joined:", player.name);
  });

  socket.on("move", data => {
    const player = players[socket.id];
    if (!player || !data) return;

    const x = Number(data.x);
    const y = Number(data.y);

    if (Number.isFinite(x)) {
      player.x = clamp(x, 0, W * TILE - 24);
    }

    if (Number.isFinite(y)) {
      player.y = clamp(y, 0, H * TILE - 30);
    }

    player.vx = clamp(Number(data.vx) || 0, -1000, 1000);
    player.vy = clamp(Number(data.vy) || 0, -1000, 1000);
    player.facing = data.facing < 0 ? -1 : 1;

    socket.broadcast.emit("playerMove", player);
  });

  socket.on("break", data => {
    const player = players[socket.id];
    if (!player || !data) return;

    const x = Math.floor(Number(data.x));
    const y = Math.floor(Number(data.y));

    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 || x >= W ||
      y < 0 || y >= H
    ) return;

    const tile = world[y][x];

    // Empty blocks and bedrock cannot be mined.
    if (!tile || tile === 5) return;

    // Keep mining within reach.
    const distance = Math.hypot(
      x * TILE + 16 - (player.x + 12),
      y * TILE + 16 - (player.y + 15)
    );

    if (distance > 160) return;

    world[y][x] = 0;

    const item =
      tile === 1 ? "grass" :
      tile === 2 ? "dirt" :
      tile === 3 ? "stone" :
      tile === 4 ? "copper_ore" :
      "stone";

    const drop = {
      id: `${Date.now()}-${Math.random()}`,
      x: x * TILE + 12,
      y: y * TILE + 12,
      item
    };

    drops.push(drop);

    io.emit("tileUpdate", {
      x,
      y,
      tile: 0,
      drop
    });
  });

  socket.on("place", data => {
    const player = players[socket.id];
    if (!player || !data) return;

    const x = Math.floor(Number(data.x));
    const y = Math.floor(Number(data.y));
    const tile = Number(data.tile);

    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 || x >= W ||
      y < 0 || y >= H ||
      world[y][x] !== 0 ||
      ![1, 2, 3, 6, 7, 8].includes(tile)
    ) return;

    const distance = Math.hypot(
      x * TILE + 16 - (player.x + 12),
      y * TILE + 16 - (player.y + 15)
    );

    if (distance > 160) return;

    world[y][x] = tile;

    io.emit("tileUpdate", { x, y, tile });
  });

  socket.on("dropPickup", id => {
    const player = players[socket.id];
    if (!player) return;

    const index = drops.findIndex(d => d.id === id);
    if (index < 0) return;

    const drop = drops[index];

    if (Math.hypot(
      drop.x - (player.x + 12),
      drop.y - (player.y + 15)
    ) > 55) return;

    drops.splice(index, 1);

    io.emit("dropRemove", id);
    socket.emit("picked", drop.item);
  });

  socket.on("structure", data => {
    const player = players[socket.id];
    if (!player || !data) return;

    const x = Math.floor(Number(data.x));
    const y = Math.floor(Number(data.y));

    const allowed = [
      "campfire",
      "workbench",
      "lantern",
      "wind_totem"
    ];

    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 || x >= W ||
      y < 0 || y >= H ||
      !allowed.includes(data.kind)
    ) return;

    if (Math.hypot(
      x * TILE + 16 - (player.x + 12),
      y * TILE + 16 - (player.y + 15)
    ) > 160) return;

    const key = `${x},${y}`;

    structures[key] = {
      kind: data.kind,
      x,
      y
    };

    io.emit("structureUpdate", {
      key,
      value: structures[key]
    });
  });

  socket.on("disconnect", () => {
    const player = players[socket.id];

    if (player) {
      console.log("Player left:", player.name);
      delete players[socket.id];
      io.emit("playerLeave", socket.id);
    } else {
      console.log("Disconnected:", socket.id);
    }
  });
});

app.get("/health", (req, res) => {
  res.json({
    status: "online",
    players: Object.keys(players).length,
    world: `${W}x${H}`
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Skyforge running on port ${PORT}`);
});
