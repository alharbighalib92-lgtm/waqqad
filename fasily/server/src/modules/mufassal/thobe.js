// Thobe measurements entered by hand (customer) or by an Al-Mufassal, in centimetres.
// Keys match the sizes derived from Bodygram scans so stores read one format.
import { z } from 'zod';

const cm = (min, max) => z.number().min(min).max(max);
export const thobeSchema = z.object({
  neck: cm(25, 60),
  collar: cm(25, 65).optional(),
  chest: cm(60, 180),
  waist: cm(50, 180).optional(),
  bellyWaist: cm(50, 190).optional(),
  hip: cm(60, 190).optional(),
  shoulderWidth: cm(30, 70),
  sleeveLength: cm(40, 90),
  upperArm: cm(20, 60).optional(),
  wrist: cm(12, 30).optional(),
  backNeckToWaist: cm(30, 70).optional(),
  thobeLength: cm(100, 175),
}).strict();
