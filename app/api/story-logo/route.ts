import { storyLogo } from "@/src/server";

export async function GET(request: Request) {
	const png = await storyLogo(new URL(request.url).searchParams.get("name") ?? "").catch(() => undefined);
	return png
		? new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } })
		: new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
