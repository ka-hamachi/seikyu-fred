import { NextRequest, NextResponse } from "next/server";
import { supabase, fetchAll } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const month = new URL(req.url).searchParams.get("month");

  const { data, error } = await fetchAll(() => {
    let q = supabase.from("receipts").select("*").order("created_at", { ascending: false });
    if (month) {
      const [y, m] = month.split("-").map(Number);
      const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
      q = q.gte("issue_date", `${month}-01`).lt("issue_date", nextMonth);
    }
    return q;
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const receipts = data.map((row) => ({
    id: row.id,
    productName: row.product_name,
    amount: row.amount,
    issueDate: row.issue_date,
    pdfFileName: row.pdf_file_name || "",
    sourceFolder: row.source_folder || "",
    driveFileId: row.drive_file_id || "",
    memo: row.memo || "",
    createdAt: row.created_at,
  }));

  return NextResponse.json(receipts);
}

export async function POST(req: NextRequest) {
  const body = await req.json();

  const { data, error } = await supabase
    .from("receipts")
    .insert({
      product_name: body.productName || "",
      amount: Number(body.amount) || 0,
      issue_date: body.issueDate || new Date().toISOString().split("T")[0],
      memo: body.memo || null,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const { id, ...updates } = await req.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const dbUpdates: Record<string, unknown> = {};
  if (updates.productName !== undefined) dbUpdates.product_name = updates.productName;
  if (updates.amount !== undefined) dbUpdates.amount = Number(updates.amount) || 0;
  if (updates.issueDate !== undefined) dbUpdates.issue_date = updates.issueDate;
  if (updates.memo !== undefined) dbUpdates.memo = updates.memo;

  const { data, error } = await supabase
    .from("receipts")
    .update(dbUpdates)
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const ids = (searchParams.get("ids") || searchParams.get("id") || "").split(",").filter(Boolean);
  if (ids.length === 0) return NextResponse.json({ error: "id or ids required" }, { status: 400 });

  const { error } = await supabase.from("receipts").delete().in("id", ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, deleted: ids.length });
}
