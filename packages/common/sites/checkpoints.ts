import { z } from 'zod';

/**
 * Checkpoints: save points of a local site's whole folder, database included, which the CLI keeps
 * outside the site (`cli/lib/checkpoints`). The schema is what the `studio checkpoint` commands
 * report.
 */

export const checkpointOriginSchema = z.discriminatedUnion( 'kind', [
	// Saved at the start of a Studio Code prompt, with the prompt and its chat's title then.
	z.object( { kind: z.literal( 'prompt' ), prompt: z.string(), chatTitle: z.string() } ),
	z.object( { kind: z.literal( 'manual' ), name: z.string().optional() } ),
	z.object( { kind: z.literal( 'pull' ) } ),
	z.object( { kind: z.literal( 'import' ) } ),
	z.object( { kind: z.literal( 'restore' ) } ),
] );

export type CheckpointOrigin = z.infer< typeof checkpointOriginSchema >;

export const checkpointSchema = z.object( {
	// Never reused for the site, even after its checkpoints are all deleted.
	id: z.string(),
	// ISO 8601.
	createdAt: z.string(),
	origin: checkpointOriginSchema,
	// The bytes deleting it gives back: what no other checkpoint of the site holds.
	frees: z.number(),
} );

export type Checkpoint = z.infer< typeof checkpointSchema >;
