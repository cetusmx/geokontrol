import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Pool, PoolClient } from 'pg';
import {
  AppError,
  CancelOrderRequestSchema,
  CancelOrderResponseSchema,
  CreateOrderRequestSchema,
  CreateOrderResponseSchema,
  CustomerSearchQuerySchema,
  CustomerSearchResponseSchema,
  ERROR_CODES,
  GetOrderDetailResponseSchema,
  ListOrdersQuerySchema,
  ListOrdersResponseSchema,
  OrderIdParamsSchema,
  PatchOrderRequestSchema,
  PatchOrderResponseSchema,
  ValidatePinRequestSchema,
  ValidatePinResponseSchema,
  getTodayInTimezone,
  isPastDateInTimezone,
  normalizeCustomerName,
  type ActiveTodayOrder,
  type CustomerSearchItem,
  type DeliveryPoint,
  type OrderAuditEvent,
  type OrderAuditEventType,
  type OrderDetail,
  type OrderStatus,
  type OrderSummary,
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

const IMMUTABLE_LOCATION_KEYS = [
  'addressText',
  'lat',
  'lng',
  'deliveryAddressText',
  'deliveryLat',
  'deliveryLng',
  'deliveryPointId',
] as const;

const ORDER_DETAIL_COLUMNS = `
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
  cancelled_at
`;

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

interface OrderSummaryRow {
  id: string;
  erp_folio: string;
  probable_delivery_date: string;
  customer_id: string;
  customer_name_snapshot: string;
  delivery_address_snapshot: string;
  delivery_lat: string;
  delivery_lng: string;
  initial_eta_seconds: number;
  initial_distance_meters: number;
  joint_delivery_group_id: string | null;
  status: OrderStatus;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface OrderAuditEventRow {
  id: string;
  order_id: string;
  event_type: OrderAuditEventType;
  payload: Record<string, unknown>;
  author_id: string;
  created_at: Date | string;
}

function mapOrderSummary(row: OrderSummaryRow): OrderSummary {
  return {
    id: row.id,
    erpFolio: row.erp_folio,
    probableDeliveryDate: row.probable_delivery_date,
    customerId: row.customer_id,
    customerNameSnapshot: row.customer_name_snapshot,
    deliveryAddressSnapshot: row.delivery_address_snapshot,
    deliveryLat: Number(row.delivery_lat),
    deliveryLng: Number(row.delivery_lng),
    initialEtaSeconds: Number(row.initial_eta_seconds),
    initialDistanceMeters: Number(row.initial_distance_meters),
    jointDeliveryGroupId: row.joint_delivery_group_id,
    status: row.status,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapOrderAuditEvent(row: OrderAuditEventRow): OrderAuditEvent {
  return {
    id: row.id,
    orderId: row.order_id,
    eventType: row.event_type,
    payload: row.payload,
    authorId: row.author_id,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

async function lockOrderForUpdate(client: PoolClient, orderId: string): Promise<OrderRow> {
  const res = await client.query<OrderRow>(
    `SELECT ${ORDER_DETAIL_COLUMNS}
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [orderId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, ERROR_CODES.ORDER_NOT_FOUND, 'Pedido no encontrado.');
  }
  return row;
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
        routeGeometry: routeResult.routeGeometry,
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

  app.get(
    '/api/v1/orders',
    {
      config: { roles: ['vendedor', 'supervisor', 'dueno'] },
      schema: {
        querystring: ListOrdersQuerySchema,
        response: { 200: ListOrdersResponseSchema },
      },
    },
    async (request) => {
      const { date, q, status, limit, cursor } = request.query;
      const effectiveDate = date ?? getTodayInTimezone(options.appTimezone);

      const baseConditions: string[] = [`(created_at AT TIME ZONE $1)::date = $2::date`];
      const baseParams: unknown[] = [options.appTimezone, effectiveDate];

      if (status) {
        baseParams.push(status);
        baseConditions.push(`status = $${baseParams.length}`);
      }

      if (q) {
        baseParams.push(escapeLikePattern(q));
        const qParam = `$${baseParams.length}`;
        baseConditions.push(
          `(erp_folio ILIKE '%' || ${qParam} || '%' ESCAPE '\\' OR customer_name_snapshot ILIKE '%' || ${qParam} || '%' ESCAPE '\\' OR delivery_address_snapshot ILIKE '%' || ${qParam} || '%' ESCAPE '\\')`,
        );
      }

      const baseWhereClause = baseConditions.join(' AND ');
      const countRes = await options.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total
         FROM orders
         WHERE ${baseWhereClause}`,
        baseParams,
      );
      const total = countRes.rows[0]?.total ?? 0;

      const pageConditions = [...baseConditions];
      const pageParams = [...baseParams];

      if (cursor) {
        const cursorRes = await options.pool.query<{
          id: string;
          created_at: Date | string;
        }>(`SELECT id, created_at FROM orders WHERE id = $1`, [cursor]);
        const cursorRow = cursorRes.rows[0];
        if (!cursorRow) {
          return {
            items: [],
            counts: { total },
            nextCursor: null,
          };
        }
        pageParams.push(cursorRow.created_at, cursorRow.id);
        pageConditions.push(
          `(created_at, id) < ($${pageParams.length - 1}, $${pageParams.length})`,
        );
      }

      const fetchLimit = limit + 1;
      pageParams.push(fetchLimit);

      const listRes = await options.pool.query<OrderSummaryRow>(
        `SELECT
           id,
           erp_folio,
           probable_delivery_date::text AS probable_delivery_date,
           customer_id,
           customer_name_snapshot,
           delivery_address_snapshot,
           delivery_lat,
           delivery_lng,
           initial_eta_seconds,
           initial_distance_meters,
           joint_delivery_group_id,
           status,
           created_by,
           created_at,
           updated_at
         FROM orders
         WHERE ${pageConditions.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         LIMIT $${pageParams.length}`,
        pageParams,
      );

      const hasMore = listRes.rows.length > limit;
      const slice = hasMore ? listRes.rows.slice(0, limit) : listRes.rows;
      const lastItem = slice[slice.length - 1];

      return {
        items: slice.map(mapOrderSummary),
        counts: { total },
        nextCursor: hasMore && lastItem ? lastItem.id : null,
      };
    },
  );

  app.get(
    '/api/v1/orders/:id',
    {
      config: { roles: ['vendedor', 'supervisor', 'dueno'] },
      schema: {
        params: OrderIdParamsSchema,
        response: { 200: GetOrderDetailResponseSchema },
      },
    },
    async (request) => {
      const { id } = request.params;

      const orderRes = await options.pool.query<OrderRow>(
        `SELECT ${ORDER_DETAIL_COLUMNS}
         FROM orders
         WHERE id = $1`,
        [id],
      );
      const orderRow = orderRes.rows[0];
      if (!orderRow) {
        throw new AppError(404, ERROR_CODES.ORDER_NOT_FOUND, 'Pedido no encontrado.');
      }

      const auditRes = await options.pool.query<OrderAuditEventRow>(
        `SELECT id, order_id, event_type, payload, author_id, created_at
         FROM order_audit_events
         WHERE order_id = $1
         ORDER BY created_at ASC, id ASC`,
        [id],
      );

      return {
        order: mapOrderDetail(orderRow),
        auditEvents: auditRes.rows.map(mapOrderAuditEvent),
      };
    },
  );

  app.patch(
    '/api/v1/orders/:id',
    {
      config: { roles: ['vendedor'] },
      preValidation: async (request) => {
        const rawBody = request.body;
        if (rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
          const invalidKeys = IMMUTABLE_LOCATION_KEYS.filter((key) => Object.hasOwn(rawBody, key));
          if (invalidKeys.length > 0) {
            const fields: Record<string, string[]> = {};
            for (const key of invalidKeys) {
              fields[key] = ['El domicilio y el pin de entrega son inmutables tras guardar.'];
            }
            throw new AppError(
              400,
              ERROR_CODES.LOCATION_FIELDS_IMMUTABLE,
              'El domicilio y las coordenadas del pedido son inmutables después de guardar.',
              fields,
            );
          }
        }
      },
      schema: {
        params: OrderIdParamsSchema,
        body: PatchOrderRequestSchema,
        response: { 200: PatchOrderResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const {
        erpFolio,
        probableDeliveryDate,
        customerName,
        deliveryReferencesText,
        contactPhone,
        deliveryWindowText,
        notes,
      } = request.body;

      if (
        erpFolio === undefined &&
        probableDeliveryDate === undefined &&
        customerName === undefined &&
        deliveryReferencesText === undefined &&
        contactPhone === undefined &&
        deliveryWindowText === undefined &&
        notes === undefined
      ) {
        throw new AppError(
          400,
          ERROR_CODES.EMPTY_PATCH_PAYLOAD,
          'Debes enviar al menos un campo permitido para actualizar.',
        );
      }

      const updatedOrder = await withTransaction(options.pool, async (client) => {
        const current = await lockOrderForUpdate(client, id);

        if (current.status !== 'capturado') {
          throw new AppError(
            409,
            ERROR_CODES.ORDER_NOT_EDITABLE_IN_STATUS,
            'El pedido solo puede editarse mientras está en estado capturado.',
          );
        }

        if (
          probableDeliveryDate !== undefined &&
          probableDeliveryDate !== current.probable_delivery_date &&
          isPastDateInTimezone(probableDeliveryDate, options.appTimezone)
        ) {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Datos de entrada inválidos.', {
            probableDeliveryDate: [
              'La fecha probable de entrega no puede ser anterior a hoy.',
            ],
          });
        }

        const nextErpFolio = erpFolio !== undefined ? erpFolio : current.erp_folio;
        const nextProbableDeliveryDate =
          probableDeliveryDate !== undefined
            ? probableDeliveryDate
            : current.probable_delivery_date;
        const nextCustomerName =
          customerName !== undefined ? customerName : current.customer_name_snapshot;
        const nextDeliveryReferences =
          deliveryReferencesText !== undefined
            ? deliveryReferencesText
            : current.delivery_references_snapshot;
        const nextContactPhone =
          contactPhone !== undefined ? contactPhone : current.contact_phone;
        const nextDeliveryWindow =
          deliveryWindowText !== undefined ? deliveryWindowText : current.delivery_window_text;
        const nextNotes = notes !== undefined ? notes : current.notes;

        const changes: Record<string, { from: unknown; to: unknown }> = {};
        if (erpFolio !== undefined && nextErpFolio !== current.erp_folio) {
          changes.erpFolio = { from: current.erp_folio, to: nextErpFolio };
        }
        if (
          probableDeliveryDate !== undefined &&
          nextProbableDeliveryDate !== current.probable_delivery_date
        ) {
          changes.probableDeliveryDate = {
            from: current.probable_delivery_date,
            to: nextProbableDeliveryDate,
          };
        }
        if (customerName !== undefined && nextCustomerName !== current.customer_name_snapshot) {
          changes.customerName = {
            from: current.customer_name_snapshot,
            to: nextCustomerName,
          };
        }
        if (
          deliveryReferencesText !== undefined &&
          nextDeliveryReferences !== current.delivery_references_snapshot
        ) {
          changes.deliveryReferencesText = {
            from: current.delivery_references_snapshot,
            to: nextDeliveryReferences,
          };
        }
        if (contactPhone !== undefined && nextContactPhone !== current.contact_phone) {
          changes.contactPhone = { from: current.contact_phone, to: nextContactPhone };
        }
        if (
          deliveryWindowText !== undefined &&
          nextDeliveryWindow !== current.delivery_window_text
        ) {
          changes.deliveryWindowText = {
            from: current.delivery_window_text,
            to: nextDeliveryWindow,
          };
        }
        if (notes !== undefined && nextNotes !== current.notes) {
          changes.notes = { from: current.notes, to: nextNotes };
        }

        if (Object.keys(changes).length === 0) {
          return mapOrderDetail(current);
        }

        const updateRes = await client.query<OrderRow>(
          `UPDATE orders
           SET erp_folio = $2,
               probable_delivery_date = $3::date,
               customer_name_snapshot = $4,
               delivery_references_snapshot = $5,
               contact_phone = $6,
               delivery_window_text = $7,
               notes = $8,
               updated_by = $9,
               updated_at = now()
           WHERE id = $1
           RETURNING ${ORDER_DETAIL_COLUMNS}`,
          [
            id,
            nextErpFolio,
            nextProbableDeliveryDate,
            nextCustomerName,
            nextDeliveryReferences,
            nextContactPhone,
            nextDeliveryWindow,
            nextNotes,
            actor.id,
          ],
        );
        const updatedRow = updateRes.rows[0]!;

        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, $2, $3::jsonb, $4)`,
          [updatedRow.id, 'edited', JSON.stringify({ changes }), actor.id],
        );

        return mapOrderDetail(updatedRow);
      });

      return { order: updatedOrder };
    },
  );

  app.post(
    '/api/v1/orders/:id/cancel',
    {
      config: { roles: ['vendedor'] },
      schema: {
        params: OrderIdParamsSchema,
        body: CancelOrderRequestSchema,
        response: { 200: CancelOrderResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const reason = request.body?.reason ?? null;

      const updatedOrder = await withTransaction(options.pool, async (client) => {
        // Pre-lock any group members in ascending id order so concurrent cancellations in the same group never deadlock.
        const groupPeekRes = await client.query<{ joint_delivery_group_id: string | null }>(
          `SELECT joint_delivery_group_id
           FROM orders
           WHERE id = $1`,
          [id],
        );
        const peekGroupId = groupPeekRes.rows[0]?.joint_delivery_group_id ?? null;
        if (peekGroupId) {
          await client.query<{ id: string }>(
            `SELECT id
             FROM orders
             WHERE joint_delivery_group_id = $1
             ORDER BY id ASC
             FOR UPDATE`,
            [peekGroupId],
          );
        }

        const current = await lockOrderForUpdate(client, id);

        if (current.status === 'asignado') {
          throw new AppError(
            409,
            ERROR_CODES.ORDER_ALREADY_ASSIGNED,
            'El pedido ya fue asignado a reparto. Solicita la cancelación al supervisor.',
          );
        }

        if (current.status !== 'capturado') {
          throw new AppError(
            409,
            ERROR_CODES.ORDER_NOT_CANCELLABLE_IN_STATUS,
            'El pedido no puede cancelarse directamente en su estado actual.',
          );
        }

        const priorGroupId = current.joint_delivery_group_id;
        const updateRes = await client.query<OrderRow>(
          `UPDATE orders
           SET status = 'cancelado',
               joint_delivery_group_id = NULL,
               cancelled_by = $2,
               cancelled_at = now(),
               updated_by = $2,
               updated_at = now()
           WHERE id = $1
           RETURNING ${ORDER_DETAIL_COLUMNS}`,
          [id, actor.id],
        );
        const updatedRow = updateRes.rows[0]!;

        if (priorGroupId) {
          const survivingRes = await client.query<{ id: string }>(
            `SELECT id
             FROM orders
             WHERE joint_delivery_group_id = $1
               AND status <> 'cancelado'
             ORDER BY id ASC
             FOR UPDATE`,
            [priorGroupId],
          );
          if (survivingRes.rows.length === 1) {
            await client.query(
              `UPDATE orders
               SET joint_delivery_group_id = NULL,
                   updated_at = now()
               WHERE id = $1`,
              [survivingRes.rows[0]!.id],
            );
          }
        }

        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, $2, $3::jsonb, $4)`,
          [
            updatedRow.id,
            'direct_cancelled',
            JSON.stringify({
              reason,
              previousStatus: current.status,
              clearedJointDeliveryGroupId: priorGroupId,
            }),
            actor.id,
          ],
        );

        await client.query(
          `INSERT INTO order_board_notices (
             order_id,
             notice_type,
             status,
             erp_folio_snapshot,
             customer_name_snapshot,
             reason,
             created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            updatedRow.id,
            'direct_cancellation_notice',
            'info',
            updatedRow.erp_folio,
            updatedRow.customer_name_snapshot,
            reason,
            actor.id,
          ],
        );

        return mapOrderDetail(updatedRow);
      });

      return { order: updatedOrder };
    },
  );

  app.post(
    '/api/v1/orders/:id/request-cancellation',
    {
      config: { roles: ['vendedor'] },
      schema: {
        params: OrderIdParamsSchema,
        body: CancelOrderRequestSchema,
        response: { 200: CancelOrderResponseSchema },
      },
    },
    async (request) => {
      const actor = request.authUser!;
      const { id } = request.params;
      const reason = request.body?.reason ?? null;

      const updatedOrder = await withTransaction(options.pool, async (client) => {
        const current = await lockOrderForUpdate(client, id);

        if (current.status !== 'asignado') {
          throw new AppError(
            409,
            ERROR_CODES.ORDER_NOT_ASSIGNED_FOR_REQUEST,
            'Solo se puede solicitar cancelación al supervisor cuando el pedido está en estado asignado.',
          );
        }

        // Guarda del vendedor: además de `asignado`, el pedido debe estar en un
        // viaje abierto (`asignado` o `en_curso`) y sin evento de entrega. Un
        // viaje cerrado/cancelado o un pedido ya entregado no admite aviso nuevo.
        const guardRes = await client.query<{
          trip_status: string | null;
          has_delivery_event: boolean;
        }>(
          `SELECT (
                    SELECT t.status
                      FROM trip_stop_orders tso
                      JOIN trip_stops ts ON ts.id = tso.trip_stop_id
                      JOIN trips t ON t.id = ts.trip_id
                     WHERE tso.order_id = o.id
                       AND tso.released_at IS NULL
                     ORDER BY t.created_at DESC, t.id DESC
                     LIMIT 1
                  ) AS trip_status,
                  EXISTS (
                    SELECT 1
                      FROM delivery_events e
                     WHERE e.order_id = o.id
                  ) AS has_delivery_event
             FROM orders o
            WHERE o.id = $1`,
          [id],
        );
        const guard = guardRes.rows[0];
        if (guard?.has_delivery_event) {
          throw new AppError(
            409,
            ERROR_CODES.ORDER_CANCELLATION_TRIP_NOT_OPEN,
            'El pedido ya tiene una entrega registrada: no admite solicitud de cancelación.',
          );
        }
        const tripStatus = guard?.trip_status ?? null;
        if (tripStatus !== 'asignado' && tripStatus !== 'en_curso') {
          throw new AppError(
            409,
            ERROR_CODES.ORDER_CANCELLATION_TRIP_NOT_OPEN,
            'El pedido no está en un viaje abierto (asignado o en curso): no admite solicitud de cancelación.',
          );
        }

        const updateRes = await client.query<OrderRow>(
          `UPDATE orders
           SET status = 'cancelacion_solicitada',
               updated_by = $2,
               updated_at = now()
           WHERE id = $1
           RETURNING ${ORDER_DETAIL_COLUMNS}`,
          [id, actor.id],
        );
        const updatedRow = updateRes.rows[0]!;

        await client.query(
          `INSERT INTO order_audit_events (order_id, event_type, payload, author_id)
           VALUES ($1, $2, $3::jsonb, $4)`,
          [
            updatedRow.id,
            'cancellation_requested',
            JSON.stringify({
              reason,
              previousStatus: current.status,
            }),
            actor.id,
          ],
        );

        await client.query(
          `INSERT INTO order_board_notices (
             order_id,
             notice_type,
             status,
             erp_folio_snapshot,
             customer_name_snapshot,
             reason,
             created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            updatedRow.id,
            'cancellation_requested',
            'pending',
            updatedRow.erp_folio,
            updatedRow.customer_name_snapshot,
            reason,
            actor.id,
          ],
        );

        return mapOrderDetail(updatedRow);
      });

      return { order: updatedOrder };
    },
  );
}
