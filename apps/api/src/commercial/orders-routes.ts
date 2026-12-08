import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import {
  AppError,
  CreateOrderRequestSchema,
  CreateOrderResponseSchema,
  CustomerSearchQuerySchema,
  CustomerSearchResponseSchema,
  ERROR_CODES,
  ValidatePinRequestSchema,
  ValidatePinResponseSchema,
  isPastDateInTimezone,
  normalizeCustomerName,
  type ActiveTodayOrder,
  type CustomerSearchItem,
  type DeliveryPoint,
  type OrderDetail,
  type OrderStatus,
  type OsrmOutcome,
} from '@geokontrol/core';
import { withTransaction } from '../db.js';
import type { OsrmClient } from '../routing/osrm-client.js';

export interface OrdersRoutesOptions {
  pool: Pool;
  osrmClient: OsrmClient;
  appTimezone: string;
}

const COORD_TOLERANCE = 1e-6;

interface CompanyCenterRow {
  dist_center_lat: string | null;
  dist_center_lng: string | null;
}

interface ValidationRow {
  id: string;
  requested_by: string;
  origin_lat: string;
  origin_lng: string;
  dest_lat: string;
  dest_lng: string;
  outcome: OsrmOutcome;
  eta_seconds: number | null;
  distance_meters: number | null;
  snap_distance_meters: number | null;
}

interface OrderRow {
  id: string;
  erp_folio: string;
  probable_delivery_date: string;
  customer_id: string;
  customer_name_snapshot: string;
  delivery_point_id: string;
  delivery_address_snapshot: string;
  delivery_references_snapshot: string | null;
  delivery_lat: string;
  delivery_lng: string;
  contact_phone: string;
  delivery_window_text: string;
  notes: string | null;
  dist_center_lat: string;
  dist_center_lng: string;
  initial_eta_seconds: number;
  initial_distance_meters: number;
  osrm_snap_distance_meters: number;
  osrm_validation_id: string;
  joint_delivery_group_id: string | null;
  status: OrderStatus;
  created_by: string;
  created_at: Date | string;
  updated_by: string | null;
  updated_at: Date | string;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
}

function mapOrderDetail(row: OrderRow): OrderDetail {
  return {
    id: row.id,
    erpFolio: row.erp_folio,
    probableDeliveryDate: row.probable_delivery_date,
    customerId: row.customer_id,
    customerNameSnapshot: row.customer_name_snapshot,
    deliveryPointId: row.delivery_point_id,
    deliveryAddressSnapshot: row.delivery_address_snapshot,
    deliveryReferencesSnapshot: row.delivery_references_snapshot,
    deliveryLat: Number(row.delivery_lat),
    deliveryLng: Number(row.delivery_lng),
    contactPhone: row.contact_phone,
    deliveryWindowText: row.delivery_window_text,
    notes: row.notes,
    distCenterLat: Number(row.dist_center_lat),
    distCenterLng: Number(row.dist_center_lng),
    initialEtaSeconds: Number(row.initial_eta_seconds),
    initialDistanceMeters: Number(row.initial_distance_meters),
    osrmSnapDistanceMeters: Number(row.osrm_snap_distance_meters),
    osrmValidationId: row.osrm_validation_id,
    jointDeliveryGroupId: row.joint_delivery_group_id,
    status: row.status,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedBy: row.updated_by,
    updatedAt: new Date(row.updated_at).toISOString(),
    cancelledBy: row.cancelled_by,
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
  };
}

function coordsDiffer(a: number, b: number): boolean {
  return Math.abs(a - b) > COORD_TOLERANCE;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

interface CustomerSearchRow {
  id: string;
  name: string;
  phone: string;
}

interface DeliveryPointRow {
  id: string;
  customer_id: string;
  address_text: string;
  references_text: string | null;
  lat: string;
  lng: string;
  last_verified_at: Date | string;
  updated_at: Date | string;
}

interface ActiveTodayOrderRow {
  id: string;
  erp_folio: string;
  customer_id: string;
  delivery_point_id: string;
  delivery_address_snapshot: string;
  status: 'capturado' | 'asignado';
  joint_delivery_group_id: string | null;
  created_at: Date | string;
}

interface JointTargetOrderRow {
  id: string;
  customer_id: string;
  delivery_point_id: string;
  status: OrderStatus;
  joint_delivery_group_id: string | null;
  is_today: boolean;
}

export async function ordersRoutes(
  fastify: FastifyInstance,
  options: OrdersRoutesOptions,
): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/api/v1/customers/search',
    {
      config: { roles: ['vendedor'] },
      schema: {
        querystring: CustomerSearchQuerySchema,
        response: { 200: CustomerSearchResponseSchema },
      },
    },
    async (request) => {
      const { q, limit } = request.query;
      const norm = normalizeCustomerName(q);
      if (norm.length === 0) {
        return { items: [] };
      }

      const likePattern = escapeLikePattern(norm);
      const customersRes = await options.pool.query<CustomerSearchRow>(
        `SELECT id, name, phone
         FROM customers
         WHERE normalized_name LIKE '%' || $1 || '%' ESCAPE '\\'
            OR normalized_name % $2
         ORDER BY
           (normalized_name LIKE $1 || '%' ESCAPE '\\') DESC,
           similarity(normalized_name, $2) DESC,
           name ASC,
           id ASC
         LIMIT $3`,
        [likePattern, norm, limit],
      );

      if (customersRes.rows.length === 0) {
        return { items: [] };
      }

      const customerIds = customersRes.rows.map((row) => row.id);

      const [pointsRes, ordersRes] = await Promise.all([
        options.pool.query<DeliveryPointRow>(
          `SELECT
             id,
             customer_id,
             address_text,
             references_text,
             lat,
             lng,
             last_verified_at,
             updated_at
           FROM delivery_points
           WHERE customer_id = ANY($1::uuid[])
           ORDER BY last_verified_at DESC, updated_at DESC, id ASC`,
          [customerIds],
        ),
        options.pool.query<ActiveTodayOrderRow>(
          `SELECT
             id,
             erp_folio,
             customer_id,
             delivery_point_id,
             delivery_address_snapshot,
             status,
             joint_delivery_group_id,
             created_at
           FROM orders
           WHERE customer_id = ANY($1::uuid[])
             AND status IN ('capturado', 'asignado')
             AND (created_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date
           ORDER BY created_at DESC, id ASC`,
          [customerIds, options.appTimezone],
        ),
      ]);

      const pointsByCustomer = new Map<string, DeliveryPoint[]>();
      for (const row of pointsRes.rows) {
        const list = pointsByCustomer.get(row.customer_id) ?? [];
        list.push({
          id: row.id,
          customerId: row.customer_id,
          addressText: row.address_text,
          referencesText: row.references_text,
          lat: Number(row.lat),
          lng: Number(row.lng),
          lastVerifiedAt: new Date(row.last_verified_at).toISOString(),
          updatedAt: new Date(row.updated_at).toISOString(),
        });
        pointsByCustomer.set(row.customer_id, list);
      }

      const ordersByCustomer = new Map<string, ActiveTodayOrder[]>();
      for (const row of ordersRes.rows) {
        const list = ordersByCustomer.get(row.customer_id) ?? [];
        list.push({
          id: row.id,
          erpFolio: row.erp_folio,
          deliveryPointId: row.delivery_point_id,
          deliveryAddressSnapshot: row.delivery_address_snapshot,
          status: row.status,
          jointDeliveryGroupId: row.joint_delivery_group_id,
          createdAt: new Date(row.created_at).toISOString(),
        });
        ordersByCustomer.set(row.customer_id, list);
      }

      const items: CustomerSearchItem[] = customersRes.rows.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        deliveryPoints: pointsByCustomer.get(row.id) ?? [],
        activeTodayOrders: ordersByCustomer.get(row.id) ?? [],
      }));

      return { items };
    },
  );

  app.post(
    '/api/v1/orders/validate-pin',
    {
      config: { roles: ['vendedor'] },
      schema: {
        body: ValidatePinRequestSchema,
        response: { 200: ValidatePinResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { lat, lng } = request.body;

      const companyRes = await options.pool.query<CompanyCenterRow>(
        `SELECT dist_center_lat, dist_center_lng
         FROM company_settings
         WHERE id = 1`,
      );
      const companyRow = companyRes.rows[0];
      if (
        !companyRow ||
        companyRow.dist_center_lat === null ||
        companyRow.dist_center_lng === null
      ) {
        throw new AppError(
          409,
          ERROR_CODES.DISTRIBUTION_CENTER_NOT_CONFIGURED,
          'El centro de distribución no está configurado.',
        );
      }

      const originLat = Number(companyRow.dist_center_lat);
      const originLng = Number(companyRow.dist_center_lng);

      const routeResult = await options.osrmClient.route({
        originLat,
        originLng,
        destLat: lat,
        destLng: lng,
      });

      const persisted = await withTransaction(options.pool, async (client) => {
        const valRes = await client.query<{ id: string; created_at: Date | string }>(
          `INSERT INTO osrm_validations (
             requested_by,
             origin_lat,
             origin_lng,
             dest_lat,
             dest_lng,
             outcome,
             eta_seconds,
             distance_meters,
             snap_distance_meters,
             http_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, created_at`,
          [
            actor.id,
            originLat,
            originLng,
            lat,
            lng,
            routeResult.outcome,
            routeResult.etaSeconds,
            routeResult.distanceMeters,
            routeResult.snapDistanceMeters,
            routeResult.httpStatus,
          ],
        );
        const validationRow = valRes.rows[0]!;

        if (routeResult.outcome === 'ruteo_no_disponible') {
          await client.query(
            `INSERT INTO operational_incidents (
               incident_type,
               severity,
               osrm_validation_id,
               detail
             )
             VALUES ($1, $2, $3, $4::jsonb)`,
            [
              'osrm_unavailable',
              'high',
              validationRow.id,
              JSON.stringify(routeResult.incidentDetail ?? { reason: 'osrm_unavailable' }),
            ],
          );
        }

        return validationRow;
      });

      return {
        validationId: persisted.id,
        outcome: routeResult.outcome,
        etaSeconds: routeResult.etaSeconds,
        distanceMeters: routeResult.distanceMeters,
        snapDistanceMeters: routeResult.snapDistanceMeters,
        distCenterLat: originLat,
        distCenterLng: originLng,
        validatedAt: new Date(persisted.created_at).toISOString(),
      };
    },
  );

  app.post(
    '/api/v1/orders',
    {
      config: { roles: ['vendedor'] },
      schema: {
        body: CreateOrderRequestSchema,
        response: { 201: CreateOrderResponseSchema },
      },
    },
    async (request, reply) => {
      const actor = request.authUser!;
      const body = request.body;

      if (isPastDateInTimezone(body.probableDeliveryDate, options.appTimezone)) {
        throw new AppError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          'Datos de entrada inválidos.',
          {
            probableDeliveryDate: [
              'La fecha probable de entrega no puede ser anterior a hoy.',
            ],
          },
        );
      }

      const createdOrder = await withTransaction(options.pool, async (client) => {
        const companyRes = await client.query<CompanyCenterRow>(
          `SELECT dist_center_lat, dist_center_lng
           FROM company_settings
           WHERE id = 1`,
        );
        const companyRow = companyRes.rows[0];
        if (
          !companyRow ||
          companyRow.dist_center_lat === null ||
          companyRow.dist_center_lng === null
        ) {
          throw new AppError(
            409,
            ERROR_CODES.DISTRIBUTION_CENTER_NOT_CONFIGURED,
            'El centro de distribución no está configurado.',
          );
        }

        const currentOriginLat = Number(companyRow.dist_center_lat);
        const currentOriginLng = Number(companyRow.dist_center_lng);

        const valRes = await client.query<ValidationRow>(
          `SELECT
             id,
             requested_by,
             origin_lat,
             origin_lng,
             dest_lat,
             dest_lng,
             outcome,
             eta_seconds,
             distance_meters,
             snap_distance_meters
           FROM osrm_validations
           WHERE id = $1
           FOR UPDATE`,
          [body.validationId],
        );
        const validation = valRes.rows[0];

        if (!validation || validation.requested_by !== actor.id) {
          throw new AppError(
            422,
            ERROR_CODES.VALIDATION_NOT_FOUND,
            'La validación vial indicada no existe o no corresponde a tu usuario.',
          );
        }

        const existingOrderRes = await client.query<{ id: string }>(
          `SELECT id
           FROM orders
           WHERE osrm_validation_id = $1
           LIMIT 1`,
          [body.validationId],
        );
        if (existingOrderRes.rows[0]) {
          throw new AppError(
            409,
            ERROR_CODES.VALIDATION_ALREADY_USED,
            'Esta validación vial ya fue utilizada para guardar otro pedido.',
          );
        }

        if (
          validation.outcome !== 'ruta_disponible' ||
          validation.eta_seconds === null ||
          validation.distance_meters === null ||
          validation.snap_distance_meters === null
        ) {
          throw new AppError(
            422,
            ERROR_CODES.VALIDATION_NOT_ROUTABLE,
            'La validación vial no tiene una ruta disponible para guardar el pedido.',
          );
        }

        const valOriginLat = Number(validation.origin_lat);
        const valOriginLng = Number(validation.origin_lng);
        const valDestLat = Number(validation.dest_lat);
        const valDestLng = Number(validation.dest_lng);

        if (
          coordsDiffer(body.lat, valDestLat) ||
          coordsDiffer(body.lng, valDestLng) ||
          coordsDiffer(currentOriginLat, valOriginLat) ||
          coordsDiffer(currentOriginLng, valOriginLng)
        ) {
          throw new AppError(
            422,
            ERROR_CODES.VALIDATION_COORDS_MISMATCH,
            'Las coordenadas del pin o del centro de distribución cambiaron después de validar. Vuelve a validar el pin.',
          );
        }

        if (body.customerId) {
          const existingCustomerRes = await client.query<{ id: string }>(
            `SELECT id FROM customers WHERE id = $1`,
            [body.customerId],
          );
          if (!existingCustomerRes.rows[0]) {
            throw new AppError(
              422,
              ERROR_CODES.VALIDATION_ERROR,
              'El cliente seleccionado no existe.',
            );
          }
        }

        if (body.deliveryPointId) {
          if (!body.customerId) {
            throw new AppError(
              422,
              ERROR_CODES.DELIVERY_POINT_CUSTOMER_MISMATCH,
              'El punto de entrega no corresponde al cliente seleccionado.',
            );
          }
          const pointCheckRes = await client.query<{ id: string; customer_id: string }>(
            `SELECT id, customer_id
             FROM delivery_points
             WHERE id = $1
             FOR UPDATE`,
            [body.deliveryPointId],
          );
          const existingPoint = pointCheckRes.rows[0];
          if (!existingPoint || existingPoint.customer_id !== body.customerId) {
            throw new AppError(
              422,
              ERROR_CODES.DELIVERY_POINT_CUSTOMER_MISMATCH,
              'El punto de entrega no corresponde al cliente seleccionado.',
            );
          }
        }

        let jointDeliveryGroupId: string | null = null;
        if (body.jointDeliveryWithOrderId) {
          const targetRes = await client.query<JointTargetOrderRow>(
            `SELECT
               id,
               customer_id,
               delivery_point_id,
               status,
               joint_delivery_group_id,
               ((created_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date) AS is_today
             FROM orders
             WHERE id = $1
             FOR UPDATE`,
            [body.jointDeliveryWithOrderId, options.appTimezone],
          );
          const targetOrder = targetRes.rows[0];

          if (
            !targetOrder ||
            !body.customerId ||
            targetOrder.customer_id !== body.customerId ||
            (targetOrder.status !== 'capturado' && targetOrder.status !== 'asignado') ||
            !targetOrder.is_today
          ) {
            throw new AppError(
              422,
              ERROR_CODES.JOINT_DELIVERY_INELIGIBLE,
              'El pedido seleccionado no es elegible para entrega conjunta.',
            );
          }

          if (!body.deliveryPointId || targetOrder.delivery_point_id !== body.deliveryPointId) {
            throw new AppError(
              422,
              ERROR_CODES.JOINT_DELIVERY_DIFFERENT_POINT,
              'La entrega conjunta requiere exactamente el mismo punto de entrega verificado.',
            );
          }

          if (targetOrder.joint_delivery_group_id) {
            jointDeliveryGroupId = targetOrder.joint_delivery_group_id;
          } else {
            const groupRes = await client.query<{ joint_delivery_group_id: string }>(
              `UPDATE orders
               SET joint_delivery_group_id = uuidv7()
               WHERE id = $1
               RETURNING joint_delivery_group_id`,
              [targetOrder.id],
            );
            jointDeliveryGroupId = groupRes.rows[0]!.joint_delivery_group_id;
          }
        }

        let customerId: string;
        if (body.customerId) {
          customerId = body.customerId;
        } else {
          const customerRes = await client.query<{ id: string }>(
            `INSERT INTO customers (name, normalized_name, phone, created_by)
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [
              body.customerName,
              normalizeCustomerName(body.customerName),
              body.contactPhone,
              actor.id,
            ],
          );
          customerId = customerRes.rows[0]!.id;
        }

        let deliveryPointId: string;
        if (body.deliveryPointId) {
          await client.query(
            `UPDATE delivery_points
             SET address_text = $2,
                 references_text = $3,
                 lat = $4,
                 lng = $5,
                 last_verified_at = now(),
                 updated_by = $6,
                 updated_at = now()
             WHERE id = $1`,
            [
              body.deliveryPointId,
              body.deliveryAddressText,
              body.deliveryReferencesText,
              valDestLat,
              valDestLng,
              actor.id,
            ],
          );
          deliveryPointId = body.deliveryPointId;
        } else {
          const pointRes = await client.query<{ id: string }>(
            `INSERT INTO delivery_points (
               customer_id,
               address_text,
               references_text,
               lat,
               lng,
               last_verified_at,
               created_by,
               updated_by
             )
             VALUES ($1, $2, $3, $4, $5, now(), $6, $6)
             RETURNING id`,
            [
              customerId,
              body.deliveryAddressText,
              body.deliveryReferencesText,
              valDestLat,
              valDestLng,
              actor.id,
            ],
          );
          deliveryPointId = pointRes.rows[0]!.id;
        }

        let orderRow: OrderRow;
        try {
          const orderRes = await client.query<OrderRow>(
            `INSERT INTO orders (
               erp_folio,
               probable_delivery_date,
               customer_id,
               customer_name_snapshot,
               delivery_point_id,
               delivery_address_snapshot,
               delivery_references_snapshot,
               delivery_lat,
               delivery_lng,
               contact_phone,
               delivery_window_text,
               notes,
               dist_center_lat,
               dist_center_lng,
               initial_eta_seconds,
               initial_distance_meters,
               osrm_snap_distance_meters,
               osrm_validation_id,
               joint_delivery_group_id,
               status,
               created_by,
               updated_by
             )
             VALUES (
               $1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
               $13, $14, $15, $16, $17, $18, $19, 'capturado', $20, $20
             )
             RETURNING
               id,
               erp_folio,
               probable_delivery_date::text AS probable_delivery_date,
               customer_id,
               customer_name_snapshot,
               delivery_point_id,
               delivery_address_snapshot,
               delivery_references_snapshot,
               delivery_lat,
               delivery_lng,
               contact_phone,
               delivery_window_text,
               notes,
               dist_center_lat,
               dist_center_lng,
               initial_eta_seconds,
               initial_distance_meters,
               osrm_snap_distance_meters,
               osrm_validation_id,
               joint_delivery_group_id,
               status,
               created_by,
               created_at,
               updated_by,
               updated_at,
               cancelled_by,
               cancelled_at`,
            [
              body.erpFolio,
              body.probableDeliveryDate,
              customerId,
              body.customerName,
              deliveryPointId,
              body.deliveryAddressText,
              body.deliveryReferencesText,
              valDestLat,
              valDestLng,
              body.contactPhone,
              body.deliveryWindowText,
              body.notes ?? null,
              valOriginLat,
              valOriginLng,
              validation.eta_seconds,
              validation.distance_meters,
              validation.snap_distance_meters,
              validation.id,
              jointDeliveryGroupId,
              actor.id,
            ],
          );
          orderRow = orderRes.rows[0]!;
        } catch (err) {
          const pgErr = err as { code?: string };
          if (pgErr.code === '23505') {
            throw new AppError(
              409,
              ERROR_CODES.VALIDATION_ALREADY_USED,
              'Esta validación vial ya fue utilizada para guardar otro pedido.',
            );
          }
          throw err;
        }

        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, $2, $3::jsonb, $4)`,
          [
            orderRow.id,
            'created',
            JSON.stringify({
              erpFolio: orderRow.erp_folio,
              probableDeliveryDate: orderRow.probable_delivery_date,
              customerId: orderRow.customer_id,
              deliveryPointId: orderRow.delivery_point_id,
              deliveryReferencesSnapshot: orderRow.delivery_references_snapshot,
              deliveryLat: Number(orderRow.delivery_lat),
              deliveryLng: Number(orderRow.delivery_lng),
              distCenterLat: Number(orderRow.dist_center_lat),
              distCenterLng: Number(orderRow.dist_center_lng),
              initialEtaSeconds: Number(orderRow.initial_eta_seconds),
              initialDistanceMeters: Number(orderRow.initial_distance_meters),
              osrmSnapDistanceMeters: Number(orderRow.osrm_snap_distance_meters),
              osrmValidationId: orderRow.osrm_validation_id,
              jointDeliveryGroupId: orderRow.joint_delivery_group_id,
              status: orderRow.status,
            }),
            actor.id,
          ],
        );

        return mapOrderDetail(orderRow);
      });

      return reply.status(201).send({ order: createdOrder });
    },
  );
}
