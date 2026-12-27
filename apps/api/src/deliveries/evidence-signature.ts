import type { DbClient } from '../db.js';

export async function loadSignatureForImage(
  db: DbClient,
  signatureId: string,
): Promise<{
  viewBoxWidth: number;
  viewBoxHeight: number;
  strokes: unknown;
} | null> {
  const result = await db.query<{
    view_box_width: number;
    view_box_height: number;
    strokes: unknown;
  }>(
    `SELECT view_box_width, view_box_height, strokes
       FROM delivery_signatures WHERE id = $1`,
    [signatureId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    viewBoxWidth: Number(row.view_box_width),
    viewBoxHeight: Number(row.view_box_height),
    strokes: row.strokes,
  };
}
