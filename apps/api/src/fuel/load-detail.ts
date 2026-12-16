import type { FuelLoadDetail } from '@geokontrol/core';
import type { DbClient } from '../db.js';
import { iso, isoOrNull } from './shared.js';
import {
  loadAssignmentsForUnits,
  loadNotFound,
  mapSummaryRow,
  parseSnapshot,
  type LoadDbRow,
  type RevisionRow,
} from './load-shared.js';
import { loadPhotoMetaByLoad } from './load-photo.js';

export async function loadFuelLoadDetail(
  client: DbClient,
  loadId: string,
): Promise<FuelLoadDetail> {
  const loadRes = await client.query<LoadDbRow>(
    `SELECT fl.id,
            fl.unit_id,
            u.code AS unit_code,
            u.plate AS unit_plate,
            fl.occurred_at,
            fl.captured_at,
            fl.captured_by,
            cb.full_name AS captured_by_name,
            fl.liters,
            fl.cost_mxn,
            fl.is_full,
            fl.note,
            fl.corrected_by,
            fl.corrected_at,
            fl.version,
            EXISTS (SELECT 1 FROM fuel_load_photos p WHERE p.fuel_load_id = fl.id) AS has_photo
       FROM fuel_loads fl
       JOIN units u ON u.id = fl.unit_id
       JOIN users cb ON cb.id = fl.captured_by
      WHERE fl.id = $1`,
    [loadId],
  );
  const row = loadRes.rows[0];
  if (!row) loadNotFound();

  const assignments = await loadAssignmentsForUnits(client, [row.unit_id]);
  const assignment = assignments.get(row.id) ?? {
    segmentId: null,
    outsideSegment: !row.is_full,
  };

  const [photo, revisionsRes, segmentRes] = await Promise.all([
    loadPhotoMetaByLoad(client, row.id),
    client.query<RevisionRow>(
      `SELECT r.id,
              r.revision,
              r.action,
              r.actor_id,
              u.full_name AS actor_name,
              r.recorded_at,
              r.changed_fields,
              r.snapshot
         FROM fuel_load_revisions r
         JOIN users u ON u.id = r.actor_id
        WHERE r.fuel_load_id = $1
        ORDER BY r.revision ASC`,
      [row.id],
    ),
    assignment.segmentId
      ? client.query<{
          id: string;
          status: 'abierto' | 'cerrado';
          opened_at: Date | string;
          closed_at: Date | string | null;
        }>(
          `SELECT id, status, opened_at, closed_at
             FROM fuel_segments
            WHERE id = $1`,
          [assignment.segmentId],
        )
      : Promise.resolve({ rows: [] as Array<{ id: string; status: 'abierto' | 'cerrado'; opened_at: Date | string; closed_at: Date | string | null }> }),
  ]);

  const segmentRow = segmentRes.rows[0];
  const segment = segmentRow
    ? {
        id: segmentRow.id,
        status: segmentRow.status,
        openedAt: iso(segmentRow.opened_at),
        closedAt: isoOrNull(segmentRow.closed_at),
      }
    : null;

  return {
    load: mapSummaryRow(row, assignment),
    revisions: revisionsRes.rows.map((revision) => ({
      id: revision.id,
      revision: revision.revision,
      action: revision.action,
      actorId: revision.actor_id,
      actorName: revision.actor_name,
      recordedAt: iso(revision.recorded_at),
      changedFields: Array.isArray(revision.changed_fields) ? revision.changed_fields : [],
      snapshot: parseSnapshot(revision.snapshot),
    })),
    photo,
    segment,
  };
}
