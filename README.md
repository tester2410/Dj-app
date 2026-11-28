# Remix Room

A phone-friendly room for a shared set. Friends join with a code and each person adds up to 7 songs. When the deadline hits, the room blends about a minute of each song into the next: tempos that already sit close are nudged together, the beats line up, and the bass hands off so the join stays clean. Everyone with the code can play the mix or download it.

Only add music you have the right to share with the room. The practice set is four original grooves, so you can hear the handoff without uploading anything.

## Run it

```bash
npm install
npm run dev
```

Open the app on port 4178. Create a room, or choose **Play a practice blend**.

The dev server stores rooms in a local Postgres-compatible database under `data/`. A published copy uses its own Postgres database when one is configured.
