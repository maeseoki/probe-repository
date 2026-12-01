import { z } from "zod";

export const UnknownStringSchema = z.literal("unknown");

export const VehicleMakeSchema = z.enum(["Ford", "Mazda", "Ford / Mazda", "unknown"]);

export const VehicleModelSchema = z.enum([
  "Probe",
  "MX-6",
  "626",
  "Probe / MX-6",
  "Probe / MX-6 / 626",
  "unknown",
]);

export const GenerationSchema = z.enum([
  "1G (1988-1992)",
  "2G (1993-1997)",
  "1G/2G",
  "unknown",
]);

export const YearRangeSchema = z.union([
  z.object({
    from: z.number().int().min(1985).max(2005),
    to: z.number().int().min(1985).max(2005),
  }),
  z.literal("unknown"),
]);

export const EngineCodeSchema = z.enum([
  "FS-DE 2.0L I4",
  "KL-DE 2.5L V6",
  "KL-ZE 2.5L V6",
  "F2 2.2L I4",
  "F2T 2.2L Turbo I4",
  "3.0L Vulcan V6",
  "unknown",
]);

export const TransmissionCodeSchema = z.enum([
  "G25M-R 5MT",
  "F4A-EL 4AT",
  "CD4E 4AT",
  "G5M-R 5MT",
  "unknown",
]);

export const MarketSchema = z.enum([
  "US/Canada",
  "Europe",
  "Spain/ES",
  "Japan",
  "Global",
  "unknown",
]);

export const ApplicabilitySchema = z.object({
  make: VehicleMakeSchema.default("Ford"),
  model: VehicleModelSchema.default("Probe"),
  generation: GenerationSchema.default("unknown"),
  years: YearRangeSchema.default("unknown"),
  engines: z.array(EngineCodeSchema).min(1).default(["unknown"]),
  transmissions: z.array(TransmissionCodeSchema).min(1).default(["unknown"]),
  markets: z.array(MarketSchema).min(1).default(["unknown"]),
  notes: z.string().optional(),
});

export type Applicability = z.infer<typeof ApplicabilitySchema>;
