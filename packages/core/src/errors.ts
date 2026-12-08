export interface ErrorEnvelope {
  code: string;
  message: string;
  fields?: Record<string, string[]>;
}

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  PASSWORD_POLICY_VIOLATION: 'PASSWORD_POLICY_VIOLATION',
  INVALID_CURRENT_PASSWORD: 'INVALID_CURRENT_PASSWORD',
  USERNAME_TAKEN: 'USERNAME_TAKEN',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  LAST_ACTIVE_ADMIN_PROTECTED: 'LAST_ACTIVE_ADMIN_PROTECTED',
  DISTRIBUTION_CENTER_NOT_CONFIGURED: 'DISTRIBUTION_CENTER_NOT_CONFIGURED',
  VALIDATION_ALREADY_USED: 'VALIDATION_ALREADY_USED',
  VALIDATION_NOT_FOUND: 'VALIDATION_NOT_FOUND',
  VALIDATION_NOT_ROUTABLE: 'VALIDATION_NOT_ROUTABLE',
  VALIDATION_COORDS_MISMATCH: 'VALIDATION_COORDS_MISMATCH',
  DELIVERY_POINT_CUSTOMER_MISMATCH: 'DELIVERY_POINT_CUSTOMER_MISMATCH',
  JOINT_DELIVERY_DIFFERENT_POINT: 'JOINT_DELIVERY_DIFFERENT_POINT',
  JOINT_DELIVERY_INELIGIBLE: 'JOINT_DELIVERY_INELIGIBLE',
  INVALID_COORDINATES: 'INVALID_COORDINATES',
  ORDER_NOT_FOUND: 'ORDER_NOT_FOUND',
  EMPTY_PATCH_PAYLOAD: 'EMPTY_PATCH_PAYLOAD',
  LOCATION_FIELDS_IMMUTABLE: 'LOCATION_FIELDS_IMMUTABLE',
  ORDER_NOT_EDITABLE_IN_STATUS: 'ORDER_NOT_EDITABLE_IN_STATUS',
  ORDER_ALREADY_ASSIGNED: 'ORDER_ALREADY_ASSIGNED',
  ORDER_NOT_CANCELLABLE_IN_STATUS: 'ORDER_NOT_CANCELLABLE_IN_STATUS',
  ORDER_NOT_ASSIGNED_FOR_REQUEST: 'ORDER_NOT_ASSIGNED_FOR_REQUEST',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES] | string;

/**
 * Domain/HTTP error serialized to `{ code, message, fields? }` without internal stack traces.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly fields?: Record<string, string[]>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    if (fields && Object.keys(fields).length > 0) {
      this.fields = fields;
    }
  }

  toEnvelope(): ErrorEnvelope {
    return this.fields
      ? { code: this.code, message: this.message, fields: this.fields }
      : { code: this.code, message: this.message };
  }
}
