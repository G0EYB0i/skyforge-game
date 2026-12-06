
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const W = 180;
const H = 90;
const TILE = 32;

// Generate the world closer to the player
const world = Array.from({ length: H }, (_, y) =>
  Array.from({ length: W }, (_, x) => {
    const surface = Math.floor(
      15 + Math.sin(x * 0.11) * 3 + Math.sin(x * 0.037) * 4
    );

    if (y < surface) return 0;
    if (y === surface) return 1;
    if (y < surface + 5) return Math.random() < 0.12 ? 3 : 2;
    if (y > H - 5) return 5;

    const r = Math.random();
    return r < 0.035 ? 4 : r < 0.10 ? 3 : 2;
  })
);

const players = {};
const drops = [];
const structures = {};

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

io.on("connection", socket => {

  socket.on("join", name => {
    const player = {
      id: socket.id,
      name: String(name || "Wanderer").slice(0, 16),
      x: 120 + Math.random() * 100,
      y: 220,
      vx: 0,
      vy: 0,
      facing: 1,
      color: ["#7bdff2", "#f7aef8", "#b2f7a1", "#ffd670"][
        Math.floor(Math.random() * 4)
      ]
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
  });

  socket.on("move", p => {
    const me = players[socket.id];
    if (!me || !p) return;

    const x = Number(p.x);
    const y = Number(p.y);

    if (Number.isFinite(x)) me.x = clamp(x, 0, W * TILE);
    if (Number.isFinite(y)) me.y = clamp(y, 0, H * TILE);

    me.vx = Number(p.vx) || 0;
    me.vy = Number(p.vy) || 0;
    me.facing = p.facing < 0 ? -1 : 1;

    io.emit("playerMove", me);
  });

  socket.on("break", p => {
    if (!p) return;

    const x = Math.floor(p.x);
    const y = Math.floor(p.y);

    if (x < 0 || x >= W || y < 0 || y >= H || !world[y][x]) return;

    const tile = world[y][x];
    world[y][x] = 0;

    const item =
      tile === 1 ? "grass" :
      tile === 2 ? "dirt" :
      tile === 3 ? "stone" :
      tile === 4 ? "copper_ore" : "bedrock";

    const drop = {
      id: Date.now() + Math.random(),
      x: x * TILE + 12,
      y: y * TILE + 12,
      item
    };

    drops.push(drop);
    io.emit("tileUpdate", { x, y, tile: 0, drop });
  });

  socket.on("place", p => {
    if (!p) return;

    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    const tile = Number(p.tile);

    if (
      x < 0 || x >= W ||
      y < 0 || y >= H ||
      world[y][x] !== 0 ||
      ![1, 2, 3, 6, 7, 8].includes(tile)
    ) return;

    world[y][x] = tile;
    io.emit("tileUpdate", { x, y, tile });
  });

  socket.on("dropPickup", id => {
    const i = drops.findIndex(d => d.id === id);
    if (i < 0) return;

    const d = drops.splice(i, 1)[0];

    io.emit("dropRemove", id);
    socket.emit("picked", d.item);
  });

  socket.on("structure", s => {
    if (!s) return;

    const key = `${Math.floor(s.x)},${Math.floor(s.y)}`;

    structures[key] = {
      kind: s.kind,
      x: s.x,
      y: s.y
    };

    io.emit("structureUpdate", {
      key,
      value: structures[key]
    });
  });

  socket.on("disconnect", () => {
    delete players[socket.id];
    io.emit("playerLeave", socket.id);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Skyforge running on port ${PORT}`);
});
