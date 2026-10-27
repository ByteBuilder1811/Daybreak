import { renderIcon } from "@/lib/icon";

export function GET(req: Request) {
  return renderIcon(192, new URL(req.url).searchParams.has("maskable"));
}
