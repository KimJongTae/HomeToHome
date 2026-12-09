import { z } from 'zod';
import { isSeoulDistrict } from './districts';
import { compareLocalDate, parseLocalDate } from './local-date';

/** Must match the Prisma enum of the same name. */
export type PropertyStatus = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'HIDDEN';

export type PropertyAction = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'HIDE' | 'UNHIDE' | 'EDIT';

export class PropertyRuleError extends Error {
  constructor(
    public readonly code: 'INVALID_TRANSITION' | 'NOT_READY',
    message: string,
  ) {
    super(message);
    this.name = 'PropertyRuleError';
  }
}

export type PropertyReadiness = { hasLocation: boolean; activeRoomCount: number; photoCount: number };

export type PropertyTransitionContext = {
  locationChanged?: boolean;
  readiness?: PropertyReadiness;
};

/** A property needs a pin, at least one ACTIVE room and one property photo to be reviewed or published. */
export function isPropertyReady(r: PropertyReadiness | undefined): boolean {
  return !!r && r.hasLocation && r.activeRoomCount >= 1 && r.photoCount >= 1;
}

/** Throws PropertyRuleError NOT_READY unless `isPropertyReady`. */
export function assertPropertyReady(r: PropertyReadiness | undefined): void {
  if (!isPropertyReady(r)) {
    throw new PropertyRuleError(
      'NOT_READY',
      'Property needs a location, at least one active room and one photo',
    );
  }
}

export function nextPropertyStatus(
  current: PropertyStatus,
  action: PropertyAction,
  ctx: PropertyTransitionContext = {},
): PropertyStatus {
  const invalid = () =>
    new PropertyRuleError('INVALID_TRANSITION', `Cannot ${action} a ${current} property`);
  switch (action) {
    case 'EDIT':
      return (current === 'PUBLISHED' || current === 'HIDDEN') && ctx.locationChanged
        ? 'PENDING_REVIEW'
        : current;
    case 'SUBMIT': {
      if (current !== 'DRAFT' && current !== 'REJECTED') throw invalid();
      assertPropertyReady(ctx.readiness);
      return 'PENDING_REVIEW';
    }
    case 'APPROVE':
      if (current !== 'PENDING_REVIEW') throw invalid();
      return 'PUBLISHED';
    case 'REJECT':
      if (current !== 'PENDING_REVIEW') throw invalid();
      return 'REJECTED';
    case 'HIDE':
      if (current !== 'PUBLISHED') throw invalid();
      return 'HIDDEN';
    case 'UNHIDE':
      if (current !== 'HIDDEN') throw invalid();
      return 'PUBLISHED';
    default:
      throw invalid();
  }
}

const localDate = z.string().refine(
  (s) => {
    try {
      parseLocalDate(s);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Invalid date (expected YYYY-MM-DD)' },
);

export const roomTypeSchema = z.enum(['PRIVATE', 'SHARED', 'STUDIO']);
export type RoomType = z.infer<typeof roomTypeSchema>;
export const genderPolicySchema = z.enum(['FEMALE_ONLY', 'MALE_ONLY', 'ANY']);
export type GenderPolicy = z.infer<typeof genderPolicySchema>;

export const propertyInputSchema = z
  .object({
    title: z.string().min(1).max(100),
    description: z.string().min(1).max(5000),
    address: z.string().min(1).max(200),
    district: z.string().refine(isSeoulDistrict, { message: 'Unknown Seoul district' }),
    lat: z.number().min(37.4).max(37.75).optional(),
    lng: z.number().min(126.7).max(127.25).optional(),
    genderPolicy: genderPolicySchema,
    amenities: z.array(z.string().min(1).max(50)).max(30),
    rules: z.string().max(2000),
  })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), {
    message: 'lat and lng must be provided together',
    path: ['lat'],
  });
export type PropertyInput = z.infer<typeof propertyInputSchema>;

export const roomInputSchema = z.object({
  name: z.string().min(1).max(50),
  type: roomTypeSchema,
  monthlyRentKrw: z.number().int().min(100_000).max(20_000_000),
  depositKrw: z.number().int().min(0).max(100_000_000),
  availableFrom: localDate,
  maxOccupants: z.number().int().min(1).max(10),
});
export type RoomInput = z.infer<typeof roomInputSchema>;

export const roomBlockInputSchema = z
  .object({
    startDate: localDate,
    endDate: localDate,
    reason: z.string().max(200).optional(),
  })
  .refine(
    (v) => {
      try {
        return compareLocalDate(v.endDate, v.startDate) > 0;
      } catch {
        return true; // invalid dates are reported by the field checks
      }
    },
    { message: 'endDate must be after startDate', path: ['endDate'] },
  );
export type RoomBlockInput = z.infer<typeof roomBlockInputSchema>;
