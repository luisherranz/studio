import {
	readAlwaysAllowedTools,
	setToolAlwaysAllowed,
} from '@studio/common/lib/user-settings/user-preferences';
import type { SessionManager } from '@earendil-works/pi-coding-agent';
import type { ApprovalGate, ToolResult } from '@studio/agent/node/tools/define-tool';
import type { ApprovalDecision, ApprovalRequest } from '@studio/agent/protocol/approvals';
import type {
	StudioCustomEntryDataMap,
	StudioCustomEntryType,
} from '@studio/agent/protocol/sessions/entry-types';

// Who answers a turn's approval requests: the terminal, or the app the CLI was
// forked by. A turn without them has no one to ask.
export interface TurnApprovals {
	// A request now waits for a decision.
	requested( request: ApprovalRequest ): void;
	// A request's final decision, however it was reached; once for every request announced.
	settled( toolCallId: string, decision: ApprovalDecision ): void;
}

const DECLINED =
	'Not run: the user declined this action. Do not call it again. Acknowledge their decision, then end your reply by asking what they would like to do instead.';
const BLOCKED =
	'Not run: this action needs the user’s approval, and no one is here to give it. Tell the user what you wanted to do.';

const notRun = ( text: string ): ToolResult => ( { content: [ { type: 'text', text } ] } );

function appendEntry< T extends StudioCustomEntryType >(
	session: SessionManager,
	customType: T,
	data: StudioCustomEntryDataMap[ T ]
): void {
	session.appendCustomEntry( customType, data );
}

/**
 * Answers the approval requests of one turn's tools. A request that offers
 * "Always allow" for a tool the user always allows runs at once, and one with no
 * one to ask is blocked; neither is recorded. Any other is recorded in the
 * session, announced, and waits for `decide`, or for `denyAll` when the turn stops, after
 * which every call is denied.
 */
export function createApprovalGate( session: SessionManager, approvals?: TurnApprovals ) {
	const pending = new Map<
		string,
		{ request: ApprovalRequest; resolve: ( decision: ApprovalDecision ) => void }
	>();

	const settle = ( toolCallId: string, decision: ApprovalDecision ) => {
		const waiting = pending.get( toolCallId );
		if ( ! waiting ) {
			return;
		}
		pending.delete( toolCallId );
		appendEntry( session, 'studio.approval_decision', { toolCallId, decision } );
		approvals?.settled( toolCallId, decision );
		waiting.resolve( decision );
	};

	// The tools the user just chose "Always allow" for, until the choice is stored.
	const storing = new Map< string, Promise< void > >();
	// Once the turn stops, a call that reaches its ask later, as one still resolving its target
	// does, is denied too.
	let stopped = false;

	const ask: ApprovalGate = async ( request ) => {
		const allowed =
			request.canAlwaysAllow &&
			( ( await readAlwaysAllowedTools() ).includes( request.toolName ) ||
				storing.has( request.toolName ) );
		if ( stopped ) {
			return notRun( DECLINED );
		}
		if ( allowed ) {
			await storing.get( request.toolName );
			return stopped ? notRun( DECLINED ) : undefined;
		}
		if ( ! approvals ) {
			return notRun( BLOCKED );
		}
		const decision = await new Promise< ApprovalDecision >( ( resolve ) => {
			pending.set( request.toolCallId, { request, resolve } );
			appendEntry( session, 'studio.approval_request', request );
			approvals.requested( request );
		} );
		return decision === 'deny' ? notRun( DECLINED ) : undefined;
	};

	// "Always allow" on a request that doesn't offer it approves that request alone.
	const decide = ( toolCallId: string, decision: ApprovalDecision ) => {
		const waiting = pending.get( toolCallId );
		if ( ! waiting ) {
			return;
		}
		if ( decision !== 'always' || ! waiting.request.canAlwaysAllow ) {
			// Only an explicit yes runs the action.
			settle( toolCallId, decision === 'always' || decision === 'approve' ? 'approve' : 'deny' );
			return;
		}
		const { toolName } = waiting.request;
		// A request that doesn't offer "Always allow", such as deleting a whole site, keeps waiting.
		const others = [ ...pending.values() ]
			.map( ( { request } ) => request )
			.filter(
				( request ) =>
					request.toolName === toolName &&
					request.toolCallId !== toolCallId &&
					request.canAlwaysAllow
			);
		// Stored before the requests settle, so whoever reads the preference on
		// `settled` finds it. The user approved the action, so it runs even if
		// storing fails.
		const store = setToolAlwaysAllowed( toolName, true )
			.catch( ( error ) => console.warn( `Failed to always allow ${ toolName }:`, error ) )
			.then( () => {
				storing.delete( toolName );
				settle( toolCallId, 'always' );
				for ( const other of others ) {
					settle( other.toolCallId, 'approve' );
				}
			} );
		storing.set( toolName, store );
	};

	const denyAll = () => {
		stopped = true;
		for ( const toolCallId of [ ...pending.keys() ] ) {
			settle( toolCallId, 'deny' );
		}
	};

	return { ask, decide, denyAll };
}
