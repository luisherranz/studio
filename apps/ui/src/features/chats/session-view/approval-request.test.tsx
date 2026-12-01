import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { createFakeConnector, makeSession, makeSite } from '@/test/fake-connector';
import { renderApp } from '@/test/render';
import { approvalRequestEntry, assistantToolCallEntry, promptEntry } from '@/test/session-entries';
import type { AgentRunEvent, SessionEntry } from '@/data/core';
import type { FakeConnector } from '@/test/fake-connector';
import type { ApprovalRequest } from '@studio/agent/protocol/approvals';

const COMPOSER = { name: 'Message WordPress Studio' };
const site = makeSite( { id: 'one', name: 'My site', path: '/sites/my-site' } );

const deletion = ( name: string, toolCallId: string ): ApprovalRequest => ( {
	toolCallId,
	toolName: 'site_delete',
	title: `Delete site “${ name }”?`,
	consequences: [ 'This will remove the site from Studio. Its files will stay on your computer.' ],
	canAlwaysAllow: false,
	approvedLabel: 'Site deletion approved',
	deniedLabel: 'Site deletion denied',
} );

// The model's message deleting two sites, as the agent records it.
const deleteTwoSites = {
	type: 'message',
	id: 'delete-two',
	parentId: null,
	timestamp: '2026-06-05T12:00:00.000Z',
	message: {
		role: 'assistant',
		content: [ 'call-a', 'call-b' ].map( ( id, index ) => ( {
			type: 'toolCall',
			id,
			name: 'site_delete',
			arguments: { nameOrPath: index ? 'Site B' : 'Site A' },
		} ) ),
	},
} as unknown as SessionEntry;

function chat( id: string, entries: SessionEntry[] = [] ) {
	return {
		summary: makeSession( {
			id,
			title: `${ id } chat`,
			ownerSiteId: 'one',
			ownerSitePath: site.path,
		} ),
		entries,
	};
}

function emit( connector: FakeConnector, sessionId: string, event: AgentRunEvent[ 'event' ] ) {
	act( () => connector.emit( 'onAgentEvent', { sessionId, runId: `${ sessionId }-run`, event } ) );
}

const timestamp = () => new Date().toISOString();

// The chat once it has settled, past the checks that hold it back.
async function openChat() {
	await screen.findByRole( 'button', { name: 'Site menu' } );
	const composer = await screen.findByRole( 'combobox', COMPOSER );
	await waitFor( () => expect( composer ).toBeEnabled() );
	return composer;
}

beforeEach( () => {
	localStorage.clear();
} );

it( 'asks with a card in place of each call, one at a time, while the composer stays locked', async () => {
	const connector = createFakeConnector( {
		sites: [ site ],
		sessions: [ chat( 'deleting', [ promptEntry( 'Delete both sites' ), deleteTwoSites ] ) ],
	} );
	renderApp( { connector, path: '/sessions/deleting' } );
	const composer = await openChat();
	emit( connector, 'deleting', { type: 'run.started', timestamp: timestamp() } );
	await screen.findByRole( 'button', { name: 'Stop response' } );

	emit( connector, 'deleting', {
		type: 'approval.requested',
		timestamp: timestamp(),
		request: deletion( 'Site A', 'call-a' ),
	} );
	emit( connector, 'deleting', {
		type: 'approval.requested',
		timestamp: timestamp(),
		request: deletion( 'Site B', 'call-b' ),
	} );

	const card = await screen.findByRole( 'group', { name: 'Delete site “Site A”?' } );
	expect( card ).toHaveAccessibleDescription(
		'This will remove the site from Studio. Its files will stay on your computer.'
	);
	expect(
		screen.queryByRole( 'group', { name: 'Delete site “Site B”?' } )
	).not.toBeInTheDocument();
	expect(
		within( card )
			.getAllByRole( 'button' )
			.map( ( button ) => button.textContent )
	).toEqual( [ 'Yes, go ahead', 'No, stop' ] );
	await waitFor( () => expect( card ).toHaveFocus() );
	expect( composer ).toHaveAttribute( 'aria-readonly', 'true' );
	expect( screen.getByRole( 'button', { name: 'Stop response' } ) ).toBeVisible();
	// The cards are all the turn's activity holds: no row of either call, folded or not.
	expect(
		screen.queryByRole( 'button', { name: /^Waiting/, expanded: false } )
	).not.toBeInTheDocument();
	expect( screen.queryByText( 'Delete site Site A' ) ).not.toBeInTheDocument();
	expect( screen.queryByText( 'Delete site Site B' ) ).not.toBeInTheDocument();

	fireEvent.keyDown( card, { key: 'Enter' } );
	expect( connector.decideAgentRunApproval ).not.toHaveBeenCalled();
	fireEvent.keyDown( card, { key: 'Escape' } );

	expect( connector.decideAgentRunApproval ).toHaveBeenCalledWith(
		'deleting-run',
		'call-a',
		'deny'
	);
	const next = await screen.findByRole( 'group', { name: 'Delete site “Site B”?' } );
	emit( connector, 'deleting', {
		type: 'approval.settled',
		timestamp: timestamp(),
		toolCallId: 'call-a',
		decision: 'deny',
	} );
	expect( await screen.findByText( 'Site deletion denied' ) ).toBeVisible();

	fireEvent.click( within( next ).getByRole( 'button', { name: 'Yes, go ahead' } ) );
	expect( connector.decideAgentRunApproval ).toHaveBeenLastCalledWith(
		'deleting-run',
		'call-b',
		'approve'
	);
	emit( connector, 'deleting', {
		type: 'approval.settled',
		timestamp: timestamp(),
		toolCallId: 'call-b',
		decision: 'approve',
	} );
	expect( await screen.findByText( 'Site deletion approved' ) ).toBeVisible();
	expect( composer ).not.toHaveAttribute( 'aria-readonly' );
	expect( composer ).toHaveFocus();
	fireEvent.click( screen.getByRole( 'button', { name: /^Working/, expanded: false } ) );
	expect( screen.getByText( 'Delete site Site B' ) ).toBeVisible();
} );

it( 'shows the card again for a request the run still waits on after a reload', async () => {
	const request = deletion( 'My Fresh Website', 'tool-call-1' );
	const connector = createFakeConnector(
		{
			sites: [ site ],
			sessions: [
				chat( 'waiting', [
					promptEntry( 'Delete my site' ),
					assistantToolCallEntry( 'site_delete', { nameOrPath: 'My Fresh Website' } ),
					approvalRequestEntry( request ),
				] ),
			],
		},
		{
			getActiveAgentRuns: async () => [
				{
					runId: 'waiting-run',
					sessionId: 'waiting',
					startedAt: Date.now(),
					phase: 'running',
					pendingApprovals: [ request ],
				},
			],
		}
	);
	renderApp( { connector, path: '/sessions/waiting' } );

	await openChat();
	const card = await screen.findByRole( 'group', { name: 'Delete site “My Fresh Website”?' } );
	fireEvent.click( within( card ).getByRole( 'button', { name: 'Yes, go ahead' } ) );

	expect( connector.decideAgentRunApproval ).toHaveBeenCalledWith(
		'waiting-run',
		'tool-call-1',
		'approve'
	);
} );

it( 'offers Always allow on a request that offers it', async () => {
	const connector = createFakeConnector( {
		sites: [ site ],
		sessions: [
			chat( 'pushing', [
				promptEntry( 'Push my site' ),
				assistantToolCallEntry( 'site_push', { nameOrPath: 'My site', remoteSite: 'wpcom:111' } ),
			] ),
		],
	} );
	renderApp( { connector, path: '/sessions/pushing' } );
	await openChat();
	emit( connector, 'pushing', { type: 'run.started', timestamp: timestamp() } );

	emit( connector, 'pushing', {
		type: 'approval.requested',
		timestamp: timestamp(),
		request: {
			toolCallId: 'tool-call-1',
			toolName: 'site_push',
			title: 'Push “My site” to “My Live Site”?',
			consequences: [ 'This will replace the live site’s content with your local site’s.' ],
			canAlwaysAllow: true,
			approvedLabel: 'Push to WordPress.com approved',
			deniedLabel: 'Push to WordPress.com denied',
		},
	} );

	const card = await screen.findByRole( 'group', { name: 'Push “My site” to “My Live Site”?' } );
	expect(
		within( card )
			.getAllByRole( 'button' )
			.map( ( button ) => button.textContent )
	).toEqual( [ 'Yes, go ahead', 'Always allow', 'No, stop' ] );
	fireEvent.click( within( card ).getByRole( 'button', { name: 'Always allow' } ) );
	expect( connector.decideAgentRunApproval ).toHaveBeenCalledWith(
		'pushing-run',
		'tool-call-1',
		'always'
	);
} );

it( 'marks a chat waiting on a request as needing an answer while the user is in another', async () => {
	const connector = createFakeConnector( {
		sites: [ site ],
		sessions: [ chat( 'waiting' ), chat( 'other' ) ],
	} );
	renderApp( { connector, path: '/sessions/other' } );
	await openChat();
	const waitingChat = within( screen.getByRole( 'group', { name: 'My site chats' } ) ).getByRole(
		'button',
		{ name: 'Waiting chat' }
	);

	emit( connector, 'waiting', { type: 'run.started', timestamp: timestamp() } );
	emit( connector, 'waiting', {
		type: 'approval.requested',
		timestamp: timestamp(),
		request: deletion( 'My site', 'tool-call-1' ),
	} );

	await waitFor( () =>
		expect(
			within( waitingChat ).getByRole( 'status', { name: 'WordPress Studio needs an answer.' } )
		).toBeVisible()
	);
} );
