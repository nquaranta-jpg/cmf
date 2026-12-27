import { retryKept } from "./lib/appretry.mjs";

// Every 10 minutes: sends the CMF app the quote requests it missed (lib/appretry.mjs). Netlify runs it on the schedule
// only, never from a web address, and it answers with nothing. Keep `export default`: Netlify gives Blobs storage to it.
export default async () => {
  const counts = await retryKept();
  if (counts.kept) console.log("app retry:", JSON.stringify(counts));
  return new Response(null, { status: 204 });
};

export const config = { schedule: "*/10 * * * *" };
