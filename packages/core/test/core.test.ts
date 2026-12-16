import { describe, expect, it } from 'vitest';
import {
  AdminCatalogsSchema,
  CancelOrderRequestSchema,
  CatalogEntryIdParamsSchema,
  CreateCatalogAssistantRequestSchema,
  CreateCatalogOperatorRequestSchema,
  CreateCatalogUnitRequestSchema,
  CreateOrderRequestSchema,
  CreateUserRequestSchema,
  CrewAvailabilityQuerySchema,
  CrewAvailabilitySchema,
  CustomerSearchQuerySchema,
  CustomerSearchResponseSchema,
  ERROR_CODES,
  GetOrderDetailResponseSchema,
  ListBoardNoticesQuerySchema,
  ListOrdersQuerySchema,
  ListOrdersResponseSchema,
  LoginRequestSchema,
  MUST_CHANGE_PASSWORD_ROUTE,
  PatchOrderRequestSchema,
  REDIRECT_MAP,
  ROLES,
  SaveTripRequestSchema,
  UpdateCatalogAssistantRequestSchema,
  UpdateCatalogOperatorRequestSchema,
  UpdateCatalogUnitRequestSchema,
  UpdateCompanyRequestSchema,
  UpdateUserRequestSchema,
  ValidatePinRequestSchema,
  ValidatePinResponseSchema,
  getPostLoginRedirect,
  getTodayInTimezone,
  dayRangeInTimezone,
  JourneyQuerySchema,
  JOURNEY_ENTRY_KINDS,
  isPastDateInTimezone,
  isValidCalendarDate,
  normalizeCustomerName,
  normalizeFuelReferenceL100km,
  validatePasswordPolicy,
} from '../src/index.js';

describe('roles and redirects', () => {
  it('defines the 4 fixed roles and their landing routes', () => {
    expect(ROLES).toEqual(['vendedor', 'supervisor', 'dueno', 'administrador']);
    expect(REDIRECT_MAP).toEqual({
      vendedor: '/mostrador',
      supervisor: '/despacho',
      dueno: '/analisis',
      administrador: '/admin/cuentas',
    });
  });

  it('redirects to /cambiar-clave when mustChangePassword is true', () => {
    expect(getPostLoginRedirect({ role: 'vendedor', mustChangePassword: true })).toBe(
      MUST_CHANGE_PASSWORD_ROUTE,
    );
    expect(getPostLoginRedirect({ role: 'administrador', mustChangePassword: false })).toBe(
      '/admin/cuentas',
    );
  });
});

describe('fuel reference normalization', () => {
  it('normaliza a dos decimales, acepta vacío solo cuando se permite y conserva mensajes', () => {
    expect(normalizeFuelReferenceL100km('8.5')).toEqual({ value: '8.50', error: null });
    expect(normalizeFuelReferenceL100km('+008.20')).toEqual({
      value: '8.20',
      error: null,
    });
    expect(normalizeFuelReferenceL100km('', { allowEmpty: true })).toEqual({
      value: null,
      error: null,
    });
    expect(normalizeFuelReferenceL100km('')).toEqual({
      value: null,
      error: 'Captura un valor entre 0.01 y 100.00 L/100 km.',
    });
    expect(normalizeFuelReferenceL100km('8.555')).toEqual({
      value: null,
      error: 'Usa hasta dos decimales.',
    });
    expect(normalizeFuelReferenceL100km('-1')).toEqual({
      value: null,
      error: 'Captura un valor entre 0.01 y 100.00 L/100 km.',
    });
    expect(normalizeFuelReferenceL100km('100.01')).toEqual({
      value: null,
      error: 'Captura un valor entre 0.01 y 100.00 L/100 km.',
    });
  });
});

describe('password policy and DTO schemas', () => {
  it('enforces >= 10 chars, non-blank, and distinct from current password', () => {
    expect(validatePasswordPolicy('short123')).toEqual({
      valid: false,
      violations: ['La contraseña debe tener al menos 10 caracteres.'],
    });
    expect(validatePasswordPolicy('          ')).toEqual({
      valid: false,
      violations: ['La contraseña no puede estar compuesta solo por espacios.'],
    });
    expect(validatePasswordPolicy('Temporal123!', 'Temporal123!')).toEqual({
      valid: false,
      violations: ['La nueva contraseña debe ser distinta a la contraseña actual o temporal.'],
    });
    expect(validatePasswordPolicy('NuevaClaveSegura1!', 'Temporal123!')).toEqual({
      valid: true,
      violations: [],
    });
  });

  it('normalizes mixed-case username on login and create-user', () => {
    const login = LoginRequestSchema.parse({ username: '  R.Salazar ', password: 'secret' });
    expect(login.username).toBe('r.salazar');

    const created = CreateUserRequestSchema.parse({
      username: ' C.Mendoza ',
      fullName: 'Carla Mendoza',
      role: 'vendedor',
      temporaryPassword: 'TempPassword123',
    });
    expect(created.username).toBe('c.mendoza');
  });

  it('rejects empty PATCH user payloads and out-of-range company coordinates', () => {
    expect(UpdateUserRequestSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateCompanyRequestSchema.safeParse({
        legalName: 'Ferretería SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 91,
        distCenterLng: -101.6,
      }).success,
    ).toBe(false);
    expect(
      UpdateCompanyRequestSchema.safeParse({
        legalName: 'Ferretería SA',
        tradeName: 'Matriz',
        addressText: 'Blvd 1',
        distCenterLat: 21.1,
        distCenterLng: -181,
      }).success,
    ).toBe(false);
    expect(ERROR_CODES.LAST_ACTIVE_ADMIN_PROTECTED).toBe('LAST_ACTIVE_ADMIN_PROTECTED');
  });
});

describe('E01-S2 order capture schemas, phone digits, and timezone date checks', () => {
  const validPayload = {
    erpFolio: '  REM-4821  ',
    probableDeliveryDate: '2026-12-08',
    customerName: '  Constructora del Bajío S.A.  ',
    deliveryAddressText: '  Blvd. Adolfo López Mateos 1420  ',
    contactPhone: '  477 812 3490  ',
    deliveryWindowText: '  08:00 a 14:00  ',
    notes: '   ',
    lat: 21.1167,
    lng: -101.6833,
    validationId: '01950000-0000-7000-8000-000000000001',
  };

  it('trims order fields, converts blank notes to null, and requires digits in phone', () => {
    const parsed = CreateOrderRequestSchema.parse(validPayload);
    expect(parsed.erpFolio).toBe('REM-4821');
    expect(parsed.customerName).toBe('Constructora del Bajío S.A.');
    expect(parsed.deliveryAddressText).toBe('Blvd. Adolfo López Mateos 1420');
    expect(parsed.contactPhone).toBe('477 812 3490');
    expect(parsed.deliveryWindowText).toBe('08:00 a 14:00');
    expect(parsed.deliveryReferencesText).toBeNull();
    expect(parsed.notes).toBeNull();

    const parsedWithRefs = CreateOrderRequestSchema.parse({
      ...validPayload,
      deliveryReferencesText: '  Portón azul frente a Pemex  ',
    });
    expect(parsedWithRefs.deliveryReferencesText).toBe('Portón azul frente a Pemex');
    expect(
      CreateOrderRequestSchema.parse({ ...validPayload, deliveryReferencesText: '   ' })
        .deliveryReferencesText,
    ).toBeNull();
    expect(
      CreateOrderRequestSchema.safeParse({
        ...validPayload,
        deliveryReferencesText: 'x'.repeat(501),
      }).success,
    ).toBe(false);

    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, erpFolio: '   ' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, customerName: '  ' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, deliveryAddressText: '' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, deliveryWindowText: '  ' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, contactPhone: 'sin-numero' }).success,
    ).toBe(false);
    expect(
      CreateOrderRequestSchema.safeParse({ ...validPayload, contactPhone: '---' }).success,
    ).toBe(false);
    expect(
      ValidatePinRequestSchema.safeParse({ lat: -91, lng: -101 }).success,
    ).toBe(false);
    expect(
      ValidatePinRequestSchema.safeParse({ lat: 21, lng: 181 }).success,
    ).toBe(false);

    const parsedWithoutGeometry = ValidatePinResponseSchema.parse({
      validationId: '01950000-0000-7000-8000-000000000101',
      outcome: 'ruta_disponible',
      etaSeconds: 1200,
      distanceMeters: 10000,
      snapDistanceMeters: 15,
      distCenterLat: 21.1,
      distCenterLng: -101.6,
      validatedAt: '2026-12-08T16:00:00.000Z',
    });
    expect(parsedWithoutGeometry.routeGeometry).toEqual([]);

    const parsedWithGeometry = ValidatePinResponseSchema.parse({
      validationId: '01950000-0000-7000-8000-000000000102',
      outcome: 'ruta_disponible',
      etaSeconds: 1200,
      distanceMeters: 10000,
      snapDistanceMeters: 15,
      distCenterLat: 21.1,
      distCenterLng: -101.6,
      validatedAt: '2026-12-08T16:00:00.000Z',
      routeGeometry: [
        { lat: 21.1, lng: -101.6 },
        { lat: 21.12, lng: -101.65 },
      ],
    });
    expect(parsedWithGeometry.routeGeometry).toEqual([
      { lat: 21.1, lng: -101.6 },
      { lat: 21.12, lng: -101.65 },
    ]);
  });

  it('validates calendar dates and past dates in APP_TIMEZONE', () => {
    expect(isValidCalendarDate('2026-02-29')).toBe(false);
    expect(isValidCalendarDate('2026-12-08')).toBe(true);

    // 2026-12-08T04:00:00Z is 2026-12-07 22:00 in America/Mexico_City (UTC-6)
    const utcMorning = new Date('2026-12-08T04:00:00.000Z');
    expect(getTodayInTimezone('America/Mexico_City', utcMorning)).toBe('2026-12-07');
    expect(isPastDateInTimezone('2026-12-07', 'America/Mexico_City', utcMorning)).toBe(false);
    expect(isPastDateInTimezone('2026-12-06', 'America/Mexico_City', utcMorning)).toBe(true);
  });

  it('normalizes customer names by stripping accents and collapsing whitespace', () => {
    expect(normalizeCustomerName('  Constructora   del   Bajío  S.A. ')).toBe(
      'constructora del bajio s.a.',
    );
  });

  it('computes the UTC half-open range of a calendar day in APP_TIMEZONE (E05-REQ-40)', () => {
    // America/Mexico_City es UTC−6: el día local va de las 06:00 UTC a las
    // 06:00 UTC del día siguiente, con el borde superior exclusivo.
    expect(dayRangeInTimezone('America/Mexico_City', '2026-12-11')).toEqual({
      from: '2026-12-11T06:00:00.000Z',
      to: '2026-12-12T06:00:00.000Z',
    });
    // El fin de mes rueda al mes siguiente sin depender del calendario del host.
    expect(dayRangeInTimezone('America/Mexico_City', '2026-12-31')).toEqual({
      from: '2026-12-31T06:00:00.000Z',
      to: '2027-01-01T06:00:00.000Z',
    });
    // Una zona con horario de verano resuelve el día del cambio con su desfase
    // real, no con el del día anterior.
    expect(dayRangeInTimezone('America/New_York', '2026-03-08')).toEqual({
      from: '2026-03-08T05:00:00.000Z',
      to: '2026-03-09T04:00:00.000Z',
    });
    expect(() => dayRangeInTimezone('America/Mexico_City', '2026-02-31')).toThrow();
    // El rango siempre avanza: una zona inválida es un error de configuración,
    // no una jornada vacía.
    expect(() => dayRangeInTimezone('Zona/Inventada', '2026-12-11')).toThrow();
  });

  it('valida la fecha de la jornada con su propio esquema (E05-REQ-40)', () => {
    // La fecha de la jornada no hereda la semántica de día operativo del
    // despacho: es un día calendario de la zona de la aplicación.
    expect(JourneyQuerySchema.parse({})).toEqual({});
    expect(JourneyQuerySchema.parse({ date: '2026-12-11' })).toEqual({ date: '2026-12-11' });
    expect(() => JourneyQuerySchema.parse({ date: '2026-02-31' })).toThrow();
    expect(() => JourneyQuerySchema.parse({ date: '11/12/2026' })).toThrow();
    // `entrega` sigue en el vocabulario de la línea de tiempo como reservada.
    expect(JOURNEY_ENTRY_KINDS).toContain('entrega');
  });
});

describe('E01-S3 customer search, pin reuse, and joint delivery schemas', () => {
  it('exposes joint delivery and mismatch error codes', () => {
    expect(ERROR_CODES.DELIVERY_POINT_CUSTOMER_MISMATCH).toBe('DELIVERY_POINT_CUSTOMER_MISMATCH');
    expect(ERROR_CODES.JOINT_DELIVERY_DIFFERENT_POINT).toBe('JOINT_DELIVERY_DIFFERENT_POINT');
    expect(ERROR_CODES.JOINT_DELIVERY_INELIGIBLE).toBe('JOINT_DELIVERY_INELIGIBLE');
  });

  it('validates customer search query min length after trim and limit bounds', () => {
    expect(CustomerSearchQuerySchema.safeParse({ q: '  a ' }).success).toBe(false);
    expect(CustomerSearchQuerySchema.safeParse({ q: 'ba', limit: '26' }).success).toBe(false);
    expect(CustomerSearchQuerySchema.safeParse({ q: 'ba', limit: '0' }).success).toBe(false);
    expect(CustomerSearchQuerySchema.parse({ q: '  Bajío  ' })).toEqual({
      q: 'Bajío',
      limit: 10,
    });
    expect(CustomerSearchQuerySchema.parse({ q: 'ba', limit: '25' })).toEqual({
      q: 'ba',
      limit: 25,
    });
  });

  it('validates CustomerSearchResponseSchema and optional S3 fields on CreateOrderRequestSchema', () => {
    const parsedResp = CustomerSearchResponseSchema.parse({
      items: [
        {
          id: '01950000-0000-7000-8000-000000000010',
          name: 'Constructora del Bajío S.A.',
          phone: '477 812 3490',
          deliveryPoints: [
            {
              id: '01950000-0000-7000-8000-000000000020',
              customerId: '01950000-0000-7000-8000-000000000010',
              addressText: 'Blvd. López Mateos 1420',
              referencesText: 'Frente a gasolinera Pemex',
              lat: 21.1167,
              lng: -101.6833,
              lastVerifiedAt: '2026-12-08T01:00:00.000Z',
              updatedAt: '2026-12-08T01:00:00.000Z',
            },
          ],
          activeTodayOrders: [
            {
              id: '01950000-0000-7000-8000-000000000030',
              erpFolio: 'REM-4809',
              deliveryPointId: '01950000-0000-7000-8000-000000000020',
              deliveryAddressSnapshot: 'Blvd. López Mateos 1420',
              status: 'capturado',
              jointDeliveryGroupId: null,
              createdAt: '2026-12-08T01:00:00.000Z',
            },
          ],
        },
      ],
    });
    expect(parsedResp.items).toHaveLength(1);

    const parsedOrder = CreateOrderRequestSchema.parse({
      erpFolio: 'REM-4821',
      probableDeliveryDate: '2026-12-08',
      customerId: '01950000-0000-7000-8000-000000000010',
      customerName: 'Constructora del Bajío S.A.',
      deliveryPointId: '01950000-0000-7000-8000-000000000020',
      deliveryAddressText: 'Blvd. López Mateos 1420',
      contactPhone: '477 812 3490',
      deliveryWindowText: '08:00 a 14:00',
      lat: 21.1167,
      lng: -101.6833,
      validationId: '01950000-0000-7000-8000-000000000001',
      jointDeliveryWithOrderId: '01950000-0000-7000-8000-000000000030',
    });
    expect(parsedOrder.customerId).toBe('01950000-0000-7000-8000-000000000010');
    expect(parsedOrder.deliveryPointId).toBe('01950000-0000-7000-8000-000000000020');
    expect(parsedOrder.jointDeliveryWithOrderId).toBe('01950000-0000-7000-8000-000000000030');

    expect(
      CreateOrderRequestSchema.safeParse({
        erpFolio: 'REM-4821',
        probableDeliveryDate: '2026-12-08',
        customerId: 'not-a-uuid',
        customerName: 'Test',
        deliveryAddressText: 'Dir',
        contactPhone: '4771234567',
        deliveryWindowText: '08:00',
        lat: 21.1,
        lng: -101.6,
        validationId: '01950000-0000-7000-8000-000000000001',
      }).success,
    ).toBe(false);
  });
});

describe('E01-S4 order edit, cancellation, and board-notice schemas', () => {
  it('exposes the 7 E01-S4 error codes', () => {
    expect(ERROR_CODES.ORDER_NOT_FOUND).toBe('ORDER_NOT_FOUND');
    expect(ERROR_CODES.EMPTY_PATCH_PAYLOAD).toBe('EMPTY_PATCH_PAYLOAD');
    expect(ERROR_CODES.LOCATION_FIELDS_IMMUTABLE).toBe('LOCATION_FIELDS_IMMUTABLE');
    expect(ERROR_CODES.ORDER_NOT_EDITABLE_IN_STATUS).toBe('ORDER_NOT_EDITABLE_IN_STATUS');
    expect(ERROR_CODES.ORDER_ALREADY_ASSIGNED).toBe('ORDER_ALREADY_ASSIGNED');
    expect(ERROR_CODES.ORDER_NOT_CANCELLABLE_IN_STATUS).toBe('ORDER_NOT_CANCELLABLE_IN_STATUS');
    expect(ERROR_CODES.ORDER_NOT_ASSIGNED_FOR_REQUEST).toBe('ORDER_NOT_ASSIGNED_FOR_REQUEST');
  });

  it('preserves undefined on PatchOrderRequestSchema without converting omitted fields to null', () => {
    const emptyParsed = PatchOrderRequestSchema.parse({});
    expect(emptyParsed.erpFolio).toBeUndefined();
    expect(emptyParsed.deliveryReferencesText).toBeUndefined();
    expect(emptyParsed.notes).toBeUndefined();

    const cleared = PatchOrderRequestSchema.parse({
      deliveryReferencesText: '   ',
      notes: null,
    });
    expect(cleared.deliveryReferencesText).toBeNull();
    expect(cleared.notes).toBeNull();
    expect(cleared.erpFolio).toBeUndefined();

    const partial = PatchOrderRequestSchema.parse({
      erpFolio: '  REM-9999  ',
      deliveryReferencesText: '  Portón verde  ',
      contactPhone: '  477 123 4567 ',
    });
    expect(partial.erpFolio).toBe('REM-9999');
    expect(partial.deliveryReferencesText).toBe('Portón verde');
    expect(partial.contactPhone).toBe('477 123 4567');
    expect(partial.notes).toBeUndefined();

    expect(
      PatchOrderRequestSchema.safeParse({ deliveryReferencesText: 'x'.repeat(501) }).success,
    ).toBe(false);
    expect(PatchOrderRequestSchema.safeParse({ contactPhone: 'abc' }).success).toBe(false);
    expect(
      PatchOrderRequestSchema.safeParse({ probableDeliveryDate: '2026-02-29' }).success,
    ).toBe(false);
  });

  it('defaults omitted CancelOrderRequestSchema body to { reason: null }', () => {
    expect(CancelOrderRequestSchema.parse(undefined)).toEqual({ reason: null });
    expect(CancelOrderRequestSchema.parse({})).toEqual({ reason: null });
    expect(CancelOrderRequestSchema.parse({ reason: '   ' })).toEqual({ reason: null });
    expect(CancelOrderRequestSchema.parse({ reason: '  Error en pin  ' })).toEqual({
      reason: 'Error en pin',
    });
  });

  it('validates ListOrdersQuery/Response, GetOrderDetailResponse, and strict ISO since on ListBoardNoticesQuery', () => {
    expect(ListOrdersQuerySchema.parse({ q: '   ' })).toEqual({
      q: undefined,
      limit: 50,
    });
    expect(ListOrdersQuerySchema.safeParse({ date: '2026-02-30' }).success).toBe(false);

    expect(
      ListOrdersResponseSchema.parse({
        items: [],
        counts: { total: 0 },
        nextCursor: null,
      }),
    ).toEqual({ items: [], counts: { total: 0 }, nextCursor: null });

    expect(
      GetOrderDetailResponseSchema.safeParse({
        order: {
          id: '01950000-0000-7000-8000-000000000001',
          erpFolio: 'REM-1',
          probableDeliveryDate: '2026-12-08',
          customerId: '01950000-0000-7000-8000-000000000002',
          customerNameSnapshot: 'Cliente',
          deliveryPointId: '01950000-0000-7000-8000-000000000003',
          deliveryAddressSnapshot: 'Calle 1',
          deliveryReferencesSnapshot: null,
          deliveryLat: 21.1,
          deliveryLng: -101.6,
          contactPhone: '477 111 2233',
          deliveryWindowText: '09:00',
          notes: null,
          distCenterLat: 21.1,
          distCenterLng: -101.6,
          initialEtaSeconds: 1200,
          initialDistanceMeters: 5000,
          osrmSnapDistanceMeters: 10,
          osrmValidationId: '01950000-0000-7000-8000-000000000004',
          jointDeliveryGroupId: null,
          status: 'capturado',
          createdBy: '01950000-0000-7000-8000-000000000005',
          createdAt: '2026-12-08T10:00:00.000Z',
          updatedBy: '01950000-0000-7000-8000-000000000005',
          updatedAt: '2026-12-08T10:00:00.000Z',
          cancelledBy: null,
          cancelledAt: null,
        },
        auditEvents: [
          {
            id: '01950000-0000-7000-8000-000000000006',
            orderId: '01950000-0000-7000-8000-000000000001',
            eventType: 'created',
            payload: { status: 'capturado' },
            authorId: '01950000-0000-7000-8000-000000000005',
            createdAt: '2026-12-08T10:00:00.000Z',
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      ListBoardNoticesQuerySchema.safeParse({ since: '2026-12-08T10:00:00.000Z' }).success,
    ).toBe(true);
    expect(
      ListBoardNoticesQuerySchema.safeParse({ since: '2026-12-08T10:00:00-06:00' }).success,
    ).toBe(true);
    expect(
      ListBoardNoticesQuerySchema.safeParse({ since: '2026-12-08T10:00:00' }).success,
    ).toBe(false);
    expect(ListBoardNoticesQuerySchema.safeParse({ since: '2026-12-08' }).success).toBe(false);
  });
});

describe('E02-S3 crew and occupancy schemas', () => {
  const unitId = '01950000-0000-7000-8000-000000000001';
  const operatorId = '01950000-0000-7000-8000-000000000002';
  const assistantId = '01950000-0000-7000-8000-000000000003';
  const tripId = '01950000-0000-7000-8000-000000000009';
  const baseTrip = {
    draftId: '01950000-0000-7000-8000-000000000010',
    departureAt: '2026-12-10T14:00:00.000Z',
    orderMode: 'manual' as const,
    unitId,
    operatorId,
    stops: [
      {
        clientId: 's-1',
        stopType: 'entrega' as const,
        shipmentIds: ['01950000-0000-7000-8000-000000000011'],
      },
    ],
  };

  it('keeps assistantIds optional and leaves the cap of five to the backend', () => {
    // Los guardados existentes no dejan de validar.
    expect(SaveTripRequestSchema.safeParse(baseTrip).success).toBe(true);

    // Sin tope en el esquema: seis ayudantes parsean y el backend responde
    // TRIP_TOO_MANY_ASSISTANTS con su propio código (E02-REQ-37).
    const six = SaveTripRequestSchema.parse({
      ...baseTrip,
      assistantIds: [
        assistantId,
        '01950000-0000-7000-8000-000000000004',
        '01950000-0000-7000-8000-000000000005',
        '01950000-0000-7000-8000-000000000006',
        '01950000-0000-7000-8000-000000000007',
        '01950000-0000-7000-8000-000000000008',
      ],
    });
    expect(six.assistantIds).toHaveLength(6);

    expect(
      SaveTripRequestSchema.safeParse({ ...baseTrip, assistantIds: ['no-es-uuid'] }).success,
    ).toBe(false);
  });

  it('describes the occupancy read with a null or an open trip reference', () => {
    expect(CrewAvailabilitySchema.safeParse({ unit: null, operator: null }).success).toBe(true);
    expect(
      CrewAvailabilitySchema.safeParse({
        unit: null,
        operator: { tripId, tripNumber: 8, status: 'asignado' },
      }).success,
    ).toBe(true);
    expect(
      CrewAvailabilitySchema.safeParse({
        unit: { tripId, tripNumber: 8, status: 'en_curso' },
        operator: { tripId, tripNumber: 8, status: 'en_curso' },
      }).success,
    ).toBe(true);
    expect(
      CrewAvailabilitySchema.safeParse({
        unit: { tripId, tripNumber: 8, status: 'en_camino' },
        operator: null,
      }).success,
    ).toBe(false);

    // Los dos parámetros son opcionales y, si llegan, deben ser uuid.
    expect(CrewAvailabilityQuerySchema.safeParse({}).success).toBe(true);
    expect(CrewAvailabilityQuerySchema.safeParse({ unitId, operatorId }).success).toBe(true);
    expect(CrewAvailabilityQuerySchema.safeParse({ unitId: '07' }).success).toBe(false);
  });
});

describe('E09-S1 admin catalog schemas', () => {
  const unitId = '01950000-0000-7000-8000-000000000001';

  it('trims required fields and turns an empty optional into null', () => {
    expect(
      CreateCatalogUnitRequestSchema.parse({ code: '  U-05  ', plate: '  JHM-3350-D ' }),
    ).toEqual({ code: 'U-05', plate: 'JHM-3350-D' });
    expect(CreateCatalogUnitRequestSchema.parse({ code: 'U-05', plate: '' })).toEqual({
      code: 'U-05',
      plate: null,
    });
    expect(CreateCatalogOperatorRequestSchema.parse({ fullName: ' Luis Ramírez ' })).toEqual({
      fullName: 'Luis Ramírez',
      phone: null,
    });
    expect(CreateCatalogAssistantRequestSchema.parse({ fullName: 'Jorge Salas' })).toEqual({
      fullName: 'Jorge Salas',
    });
  });

  it('rejects missing required fields and caps lengths', () => {
    expect(CreateCatalogUnitRequestSchema.safeParse({}).success).toBe(false);
    expect(CreateCatalogUnitRequestSchema.safeParse({ code: '' }).success).toBe(false);
    expect(CreateCatalogUnitRequestSchema.safeParse({ code: 'x'.repeat(51) }).success).toBe(false);
    expect(
      CreateCatalogUnitRequestSchema.safeParse({ code: 'U-1', plate: 'x'.repeat(31) }).success,
    ).toBe(false);
    expect(CreateCatalogOperatorRequestSchema.safeParse({}).success).toBe(false);
    expect(CreateCatalogOperatorRequestSchema.safeParse({ fullName: 'A' }).success).toBe(false);
    expect(CreateCatalogAssistantRequestSchema.safeParse({}).success).toBe(false);
  });

  it('keeps the PATCH body partial so the backend can answer EMPTY_PATCH_PAYLOAD', () => {
    expect(UpdateCatalogUnitRequestSchema.parse({})).toEqual({});
    expect(UpdateCatalogUnitRequestSchema.parse({ isActive: false })).toEqual({
      isActive: false,
    });
    expect(UpdateCatalogUnitRequestSchema.parse({ plate: '' })).toEqual({ plate: null });
    expect(UpdateCatalogOperatorRequestSchema.parse({ phone: '477 111 2222' })).toEqual({
      phone: '477 111 2222',
    });
    expect(UpdateCatalogAssistantRequestSchema.parse({ fullName: 'Nuevo Nombre' })).toEqual({
      fullName: 'Nuevo Nombre',
    });
    // `.strict()`: un campo mal escrito se rechaza como dato inválido y no se
    // confunde con un cuerpo vacío (EMPTY_PATCH_PAYLOAD).
    expect(UpdateCatalogUnitRequestSchema.safeParse({ codee: 'U-07' }).success).toBe(false);
    expect(UpdateCatalogOperatorRequestSchema.safeParse({ name: 'Luis' }).success).toBe(false);
    expect(UpdateCatalogAssistantRequestSchema.safeParse({ phone: '477 000 0000' }).success).toBe(
      false,
    );
    expect(CatalogEntryIdParamsSchema.safeParse({ id: unitId }).success).toBe(true);
    expect(CatalogEntryIdParamsSchema.safeParse({ id: 'U-01' }).success).toBe(false);
  });

  it('describes the admin read with the resolved author and nullable settings timestamp', () => {
    const parsed = AdminCatalogsSchema.parse({
      units: [
        {
          id: unitId,
          code: 'U-05',
          plate: null,
          isActive: true,
          updatedAt: '2026-12-11T18:04:00.000Z',
          updatedByName: 'R. Salazar',
        },
      ],
      operators: [],
      assistants: [],
      fuelStations: [],
      warehouses: [],
      settings: {
        stopServiceMinutes: 15,
        dispatchReservationMinutes: 20,
        updatedAt: null,
        updatedByName: null,
      },
    });
    expect(parsed.units[0]!.updatedByName).toBe('R. Salazar');
    expect(parsed.settings.updatedAt).toBeNull();
    expect(ERROR_CODES.UNIT_CODE_TAKEN).toBe('UNIT_CODE_TAKEN');
    expect(ERROR_CODES.CATALOG_ENTRY_NOT_FOUND).toBe('CATALOG_ENTRY_NOT_FOUND');
  });
});
