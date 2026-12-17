// Public build marker compiled with the client. No account, session or deployment secrets.
export const dynamic = "force-static";

export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BOOK_BUILD });
}
