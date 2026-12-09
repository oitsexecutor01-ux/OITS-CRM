import { NextResponse } from "next/server";
import { systemPrisma as prisma } from "@/lib/prisma";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "connected" });
  } catch {
    return NextResponse.json(
      { status: "degraded", database: "disconnected" },
      { status: 503 }
    );
  }
}
