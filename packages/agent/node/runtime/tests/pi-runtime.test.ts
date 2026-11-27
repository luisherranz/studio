import { rmSync } from 'node:fs';
import { ModelRegistry, SessionManager } from '@earendil-works/pi-coding-agent';
import {
	readAlwaysAllowedTools,
	setToolAlwaysAllowed,
} from '@studio/common/lib/user-settings/user-preferences';
import { findAiModel } from '@studio/providers';
import { getProviderServices } from '@studio/providers/services';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAgent } from '@studio/agent/node/agent';
import { createFakeHost, fakeSite } from '../../tests/fake-host';
import type { AgentSessionEvent, CreateAgentSessionOptions } from '@earendil-works/pi-coding-agent';
import type { StudioAgentTurnConfig, StudioAgentTurnHandle } from '@studio/agent/node/runtime';
import type { ApprovalDecision, ApprovalRequest } from '@studio/agent/protocol/approvals';
import type { AiModelId } from '@studio/providers';

const mocks = vi.hoisted( () => ( {
	createAgentSession: vi.fn(),
	createdSessions: [] as FakeSession[],
	nextEvents: null as AgentSessionEvent[] | null,
	continueEvents: [] as AgentSessionEvent[][],
	customMessages: [] as Array< { message: unknown; options: unknown } >,
	onCustomMessage: null as ( () => void ) | null,
	// Runs while the turn is in progress, as the model's tool calls would.
	onPrompt: null as ( ( session: FakeSession ) => Promise< void > ) | null,
	studioRoot: '/tmp/studio-ai-pi-runtime',
	configRoot: '/tmp/studio-ai-pi-runtime-config',
	// Holds "Always allow" back from being stored while it is set.
	holdStore: null as Promise< void > | null,
} ) );

vi.mock( '@earendil-works/pi-coding-agent', async ( importOriginal ) => {
	const actual = await importOriginal< typeof import('@earendil-works/pi-coding-agent') >();
	const stub = ( name: string ) => ( {
		name,
		label: name,
		description: name,
		parameters: {},
		execute: async () => ( { content: [ { type: 'text', text: '' } ], details: undefined } ),
	} );
	return {
		...actual,
		createAgentSession: mocks.createAgentSession,
		createReadTool: () => stub( 'Read' ),
		createWriteTool: () => stub( 'Write' ),
		createEditTool: () => stub( 'Edit' ),
		createBashTool: () => stub( 'Bash' ),
		createGrepTool: () => stub( 'Grep' ),
		createFindTool: () => stub( 'Glob' ),
		createLsTool: () => stub( 'Ls' ),
	};
} );

const host = createFakeHost( mocks.studioRoot );
const agent = createAgent( { host } );

vi.mock( '@studio/common/lib/user-settings/user-preferences', async ( importOriginal ) => {
	const actual =
		await importOriginal< typeof import('@studio/common/lib/user-settings/user-preferences') >();
	return {
		...actual,
		readAlwaysAllowedTools: vi.fn( actual.readAlwaysAllowedTools ),
		setToolAlwaysAllowed: async ( ...args: Parameters< typeof actual.setToolAlwaysAllowed > ) => {
			await mocks.holdStore;
			return actual.setToolAlwaysAllowed( ...args );
		},
	};
} );

vi.mock( '@studio/common/lib/well-known-paths', async ( importOriginal ) => {
	const actual = await importOriginal< typeof import('@studio/common/lib/well-known-paths') >();
	return {
		...actual,
		getConfigDirectory: () => mocks.configRoot,
		getAiPayloadsPath: () => `${ mocks.configRoot }/tmp/ai-payloads`,
	};
} );

const DEFAULT_MOCK_EVENTS: AgentSessionEvent[] = [
	{
		type: 'message_end',
		message: {
			role: 'assistant',
			content: [ { type: 'text', text: 'mocked wpcom response' } ],
			api: 'openai-completions',
			provider: 'studio-wpcom',
			model: 'balanced',
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: 'stop',
			timestamp: 0,
		},
	},
	{
		type: 'turn_end',
		message: {
			role: 'assistant',
			content: [ { type: 'text', text: 'mocked wpcom response' } ],
			api: 'openai-completions',
			provider: 'studio-wpcom',
			model: 'balanced',
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: 'stop',
			timestamp: 0,
		},
		toolResults: [],
	},
	{ type: 'agent_end', willRetry: false, messages: [] },
];

type MessageEndEvent = Extract< AgentSessionEvent, { type: 'message_end' } >;

const assistantMessage = (
	content: unknown[],
	stopReason: 'stop' | 'length' = 'stop'
): MessageEndEvent =>
	( {
		type: 'message_end',
		message: {
			role: 'assistant',
			content,
			api: 'openai-completions',
			provider: 'studio-wpcom',
			model: 'balanced',
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason,
			timestamp: 0,
		},
	} ) as MessageEndEvent;

class FakeSession {
	private listener?: ( event: AgentSessionEvent ) => void;
	public state: { model: { id: string; provider: string }; messages: unknown[] };
	public aborted = false;
	public disposed = false;

	constructor( public options: CreateAgentSessionOptions ) {
		this.state = {
			model: {
				id: options.model?.id ?? '',
				provider: options.model?.provider ?? '',
			},
			messages: options.sessionManager?.buildSessionContext().messages.slice() ?? [],
		};
	}

	subscribe( listener: ( event: AgentSessionEvent ) => void ): () => void {
		this.listener = listener;
		return () => {};
	}

	async prompt( _text: string ): Promise< void > {
		await mocks.onPrompt?.( this );
		const events = mocks.nextEvents ?? DEFAULT_MOCK_EVENTS;
		mocks.nextEvents = null;
		for ( const event of events ) {
			this.listener?.( event );
		}
	}

	async sendCustomMessage( message: unknown, options: unknown ): Promise< void > {
		mocks.customMessages.push( { message, options } );
		mocks.onCustomMessage?.();
		for ( const event of mocks.continueEvents.shift() ?? [] ) {
			this.listener?.( event );
		}
	}

	async abort(): Promise< void > {
		this.aborted = true;
	}

	dispose(): void {
		this.disposed = true;
	}
}

const newSession = () => SessionManager.inMemory( '/tmp/eval' );

type RuntimeTool = {
	name: string;
	description: string;
	execute: (
		toolCallId: string,
		params: Record< string, unknown >
	) => Promise< { content: Array< { type: string; text: string } > } >;
};

function getCreatedTool( name: string ): RuntimeTool {
	const tools = ( mocks.createdSessions[ 0 ].options.customTools ??
		[] ) as unknown as RuntimeTool[];
	const tool = tools.find( ( item ) => item.name === name );
	expect( tool ).toBeTruthy();
	return tool!;
}

const findAssistantText = ( events: AgentSessionEvent[] ): string | undefined => {
	for ( const e of events ) {
		if ( e.type === 'message_end' && e.message.role === 'assistant' ) {
			for ( const block of e.message.content ) {
				if ( block.type === 'text' ) return block.text;
			}
		}
	}
	return undefined;
};

// Connects through the provider serving `model`, as the CLI does.
async function connect( model: AiModelId, token = 'wpcom-token' ) {
	return findAiModel( model )?.provider === 'wpcom'
		? getProviderServices( 'wpcom' ).ai!.model( { token }, model, {} )
		: getProviderServices( 'anthropic' ).ai!.model(
				{ method: 'api-key', apiKey: 'sk-ant-test' },
				model,
				{}
		  );
}

type RuntimeConfig = Omit< StudioAgentTurnConfig, 'onEvent' | 'ai' > & {
	model: AiModelId;
	token?: string;
};

async function runRuntime( {
	model,
	token,
	...config
}: RuntimeConfig ): Promise< AgentSessionEvent[] > {
	const events: AgentSessionEvent[] = [];
	const ai = await connect( model, token );
	const handle = agent.runTurn( { ...config, ai, onEvent: ( event ) => events.push( event ) } );
	await handle.result;
	return events;
}

describe( 'pi runtime', () => {
	beforeEach( () => {
		vi.unstubAllEnvs();
		vi.stubEnv( 'WPCOM_AI_PROXY_BASE_URL', 'https://proxy.example.com' );
		mocks.createdSessions.length = 0;
		mocks.nextEvents = null;
		mocks.continueEvents = [];
		mocks.customMessages = [];
		mocks.onCustomMessage = null;
		mocks.onPrompt = null;
		mocks.createAgentSession.mockReset();
		mocks.createAgentSession.mockImplementation( async ( options: CreateAgentSessionOptions ) => {
			const session = new FakeSession( options );
			mocks.createdSessions.push( session );
			return { session, extensionsResult: { extensions: [], errors: [], runtime: {} } };
		} );
	} );

	it( 'registers the connection with pi under its provider', async () => {
		await runRuntime( { prompt: 'hello', model: 'fast', session: newSession() } );

		const options = mocks.createdSessions[ 0 ].options;
		expect( options.model?.id ).toBe( 'fast' );
		expect( options.model?.provider ).toBe( 'studio-wpcom' );
		expect( options.model?.api ).toBe( 'openai-completions' );
		const modelRegistry = new ModelRegistry( options.modelRuntime! );
		const auth = await modelRegistry.getApiKeyAndHeaders( options.model! );
		expect( auth ).toMatchObject( {
			ok: true,
			apiKey: 'wpcom-token',
			headers: { 'X-WPCOM-AI-Feature': 'studio-agent' },
		} );
	} );

	// The tier table is the provider's (wpcom/tests/ai.test.ts); this checks the
	// registration applies the connection's upstream alias and error rewrite.
	it( 'streams with the connection’s upstream model and error rewrite', async () => {
		await runRuntime( { prompt: 'hello', model: 'strong', session: newSession() } );
		const options = mocks.createdSessions[ 0 ].options;
		const body = JSON.stringify( {
			error: { code: 'cost_cap_exceeded', message: 'Monthly cost cap exceeded.' },
		} );
		const fetchSpy = vi
			.spyOn( globalThis, 'fetch' )
			.mockImplementation( async () => new Response( body, { status: 429 } ) );

		try {
			const result = await options
				.modelRuntime!.streamSimple(
					options.model!,
					{ messages: [ { role: 'user', content: 'hi', timestamp: 0 } ] },
					{ maxRetries: 0 }
				)
				.result();
			const [ url, init ] = fetchSpy.mock.calls[ 0 ];
			expect( String( url ) ).toBe( 'https://proxy.example.com/v1/messages?beta=true' );
			expect( JSON.parse( String( init?.body ) ).model ).toBe( 'strong-2' );
			expect( new Headers( init?.headers ).get( 'authorization' ) ).toBe( 'Bearer wpcom-token' );
			expect( result.errorMessage ).toMatch( /^Monthly usage limit reached: / );
		} finally {
			fetchSpy.mockRestore();
		}
	} );

	it( 'offers generate_images only when the host has an image generator', async () => {
		const toolNames = ( index: number ) =>
			( ( mocks.createdSessions[ index ].options.customTools ?? [] ) as { name: string }[] ).map(
				( tool ) => tool.name
			);
		await runRuntime( { prompt: 'hello', model: 'fast', session: newSession() } );
		host.imageGenerator = async () => async () => [];
		try {
			await runRuntime( { prompt: 'hello', model: 'fast', session: newSession() } );
		} finally {
			delete host.imageGenerator;
		}

		expect( toolNames( 0 ) ).not.toContain( 'generate_images' );
		expect( toolNames( 1 ) ).toContain( 'generate_images' );
	} );

	it( 'advertises image input per model rather than per family', async () => {
		await runRuntime( {
			prompt: 'hello',
			model: 'balanced',
			session: newSession(),
		} );
		await runRuntime( {
			prompt: 'hello',
			model: 'fast',
			session: newSession(),
		} );

		expect( mocks.createdSessions[ 0 ].options.model?.input ).toEqual( [ 'text', 'image' ] );
		expect( mocks.createdSessions[ 1 ].options.model?.input ).toEqual( [ 'text' ] );
	} );

	it( 'keeps take_screenshot for models that cannot see images, without the image', async () => {
		await runRuntime( {
			prompt: 'hello',
			model: 'balanced',
			session: newSession(),
		} );
		await runRuntime( {
			prompt: 'hello',
			model: 'fast',
			session: newSession(),
		} );

		const takeScreenshot = ( index: number ) =>
			(
				( mocks.createdSessions[ index ].options.customTools ?? [] ) as {
					name: string;
					description: string;
				}[]
			 ).find( ( tool ) => tool.name === 'take_screenshot' );
		expect( takeScreenshot( 0 )?.description ).toContain( 'analyze visually' );
		expect( takeScreenshot( 1 )?.description ).toContain( 'This model cannot view images' );
		expect( takeScreenshot( 1 )?.description ).not.toContain( 'analyze visually' );
	} );

	it( 'rejects oversized direct Write, Edit, and Bash payloads', async () => {
		await runRuntime( {
			prompt: 'hello',
			model: 'balanced',
			session: newSession(),
		} );

		const write = getCreatedTool( 'Write' );
		const edit = getCreatedTool( 'Edit' );
		const bash = getCreatedTool( 'Bash' );

		await expect(
			write.execute( 'write-call', {
				path: '/tmp/studio/site/tmp/large.txt',
				content: 'x'.repeat( 14 * 1024 + 1 ),
			} )
		).rejects.toThrow( /single-call safety limit/ );
		await expect(
			edit.execute( 'edit-call', {
				path: '/tmp/studio/site/tmp/large.txt',
				edits: [ { oldText: '<!-- anchor -->', newText: 'x'.repeat( 14 * 1024 + 1 ) } ],
			} )
		).rejects.toThrow( /single-call safety limit/ );
		await expect(
			bash.execute( 'bash-call', {
				command: 'x'.repeat( 8 * 1024 + 1 ),
			} )
		).rejects.toThrow( /single-call safety limit/ );
	} );

	describe( 'a reply with neither text nor a tool call', () => {
		const emptyReply = () => assistantMessage( [ { type: 'thinking', thinking: 'reasoning…' } ] );
		const runEndingWith = ( message: MessageEndEvent ): AgentSessionEvent[] => [
			message,
			{ type: 'agent_end', willRetry: false, messages: [ message.message ] },
		];
		const agentEnds = ( events: AgentSessionEvent[] ) =>
			events.filter(
				( event ): event is Extract< AgentSessionEvent, { type: 'agent_end' } > =>
					event.type === 'agent_end'
			);
		const runFast = () =>
			runRuntime( { prompt: 'build it', model: 'fast', session: newSession() } );

		it( 'continues the turn with a message the user does not see', async () => {
			mocks.nextEvents = runEndingWith( emptyReply() );
			mocks.continueEvents = [
				runEndingWith( assistantMessage( [ { type: 'text', text: 'Done.' } ] ) ),
			];

			const events = await runFast();

			expect( mocks.customMessages ).toEqual( [
				{
					message: {
						customType: 'studio.empty_stop_continue',
						content:
							'Your reasoning was cut off before you replied. Continue from where it stopped:\n\nreasoning…',
						display: false,
					},
					options: { triggerTurn: true },
				},
			] );
			expect( agentEnds( events ).map( ( event ) => event.willRetry ) ).toEqual( [ true, false ] );
			expect( findAssistantText( events ) ).toBe( 'Done.' );
		} );

		it( 'ends the turn after two continues', async () => {
			mocks.nextEvents = runEndingWith( emptyReply() );
			mocks.continueEvents = [ runEndingWith( emptyReply() ), runEndingWith( emptyReply() ) ];

			const events = await runFast();

			expect( mocks.customMessages ).toHaveLength( 2 );
			expect( agentEnds( events ).map( ( event ) => event.willRetry ) ).toEqual( [
				true,
				true,
				false,
			] );
		} );

		it( 'leaves a reply with text or a tool call alone', async () => {
			for ( const content of [
				[ { type: 'text', text: 'Which colours do you like?' } ],
				[ { type: 'toolCall', id: 'call-1', name: 'site_info', arguments: {} } ],
			] ) {
				mocks.nextEvents = runEndingWith( assistantMessage( content ) );
				const events = await runFast();
				expect( agentEnds( events ).map( ( event ) => event.willRetry ) ).toEqual( [ false ] );
			}
			expect( mocks.customMessages ).toHaveLength( 0 );
		} );

		it( 'ends the turn as interrupted when the user stops it first', async () => {
			mocks.nextEvents = runEndingWith( emptyReply() );
			const events: AgentSessionEvent[] = [];
			const ai = await connect( 'fast' );
			const handle = agent.runTurn( {
				prompt: 'build it',
				ai,
				session: newSession(),
				onEvent: ( event ) => {
					events.push( event );
					if ( event.type === 'agent_end' && event.willRetry ) {
						void handle.interrupt();
					}
				},
			} );
			await handle.result;

			expect( mocks.customMessages ).toHaveLength( 0 );
			const ends = agentEnds( events );
			expect( ends.map( ( event ) => event.willRetry ) ).toEqual( [ true, false ] );
			expect( ends[ 1 ].messages[ 0 ] ).toMatchObject( { stopReason: 'aborted' } );
		} );
	} );

	it( 'creates each AgentSession with the requested model', async () => {
		const session = newSession();
		const otherStudioModel = 'fast';

		await runRuntime( { prompt: 'hi', model: 'balanced', session } );
		await runRuntime( { prompt: 'follow-up', model: otherStudioModel, session } );
		await runRuntime( {
			prompt: 'still on the second model',
			model: otherStudioModel,
			session,
		} );

		expect( mocks.createdSessions.map( ( s ) => s.state.model.id ) ).toEqual( [
			'balanced',
			otherStudioModel,
			otherStudioModel,
		] );
	} );

	// The registered key wins over pi's own environment lookup.
	it( 'runs Anthropic models on the connection key, not the environment', async () => {
		vi.stubEnv( 'ANTHROPIC_API_KEY', 'sk-ant-from-env' );
		await runRuntime( { prompt: 'hello', model: 'claude-sonnet-5-5', session: newSession() } );

		const options = mocks.createdSessions[ 0 ].options;
		expect( options.model?.provider ).toBe( 'anthropic' );
		const auth = await new ModelRegistry( options.modelRuntime! ).getApiKeyAndHeaders(
			options.model!
		);
		expect( auth ).toMatchObject( { ok: true, apiKey: 'sk-ant-test' } );
	} );

	// pi parses registerProvider config values as templates, so a wpcom token
	// containing `$name` would be read as an undefined env-var reference and the
	// provider would look unauthenticated ("No API key found"). The token must be
	// escaped so pi resolves it back to the literal value.
	it( 'keeps the wpcom token configured when it contains template metacharacters', async () => {
		const tokenWithDollar = 'abc$t5CmlMyb$VRe7t1xyz';

		await runRuntime( {
			prompt: 'hello',
			token: tokenWithDollar,
			model: 'balanced',
			session: newSession(),
		} );

		const options = mocks.createdSessions[ 0 ].options;
		const modelRegistry = new ModelRegistry( options.modelRuntime! );
		expect( modelRegistry.hasConfiguredAuth( options.model! ) ).toBe( true );
		const auth = await modelRegistry.getApiKeyAndHeaders( options.model! );
		expect( auth ).toMatchObject( { ok: true, apiKey: tokenWithDollar } );
	} );

	describe( 'approval requests', () => {
		type Call = [ name: string, args: Record< string, unknown > ];
		const text = ( result: { content: Array< { text: string } > } ) => result.content[ 0 ].text;
		const deleteSite: Call = [ 'site_delete', { nameOrPath: 'My Site' } ];

		// Runs a turn whose model calls `calls` at once, as pi runs one message's tool calls.
		async function runCalls(
			calls: Call[],
			answer?: ( request: ApprovalRequest, turn: StudioAgentTurnHandle ) => void
		) {
			const session = newSession();
			const requested: ApprovalRequest[] = [];
			const settled: Array< [ string, ApprovalDecision ] > = [];
			let results: Array< { content: Array< { text: string } > } > = [];
			mocks.onPrompt = async ( fake ) => {
				const tools = ( fake.options.customTools ?? [] ) as unknown as RuntimeTool[];
				results = await Promise.all(
					calls.map( ( [ name, args ], index ) =>
						tools.find( ( tool ) => tool.name === name )!.execute( `call-${ index }`, args )
					)
				);
			};
			const ai = await connect( 'fast' );
			const turn: StudioAgentTurnHandle = agent.runTurn( {
				prompt: 'go',
				ai,
				session,
				onEvent: () => {},
				approvals: answer && {
					requested: ( request ) => {
						requested.push( request );
						answer( request, turn );
					},
					settled: ( toolCallId, decision ) => settled.push( [ toolCallId, decision ] ),
				},
			} );
			await turn.result;
			const entries = session
				.getEntries()
				.filter(
					( entry ) => entry.type === 'custom' && entry.customType.startsWith( 'studio.approval_' )
				)
				.map( ( entry ) => ( entry as { customType: string } ).customType );
			return { results, requested, settled, entries };
		}

		beforeEach( () => {
			rmSync( mocks.configRoot, { recursive: true, force: true } );
			vi.clearAllMocks();
		} );

		it( 'blocks an action that would ask when no one can approve it, recording nothing', async () => {
			const { results, entries } = await runCalls( [ deleteSite ] );

			expect( text( results[ 0 ] ) ).toMatch( /^Not run: .*no one is here to give it/ );
			expect( host.sites.delete ).not.toHaveBeenCalled();
			expect( entries ).toEqual( [] );
		} );

		it( 'runs an approved action, and answers a denied one with a result rather than an error', async () => {
			const { results, requested, settled, entries } = await runCalls(
				[ deleteSite, [ 'wp_cli', { nameOrPath: 'My Site', command: 'db reset --yes' } ] ],
				( request, turn ) =>
					turn.decide( request.toolCallId, request.toolName === 'site_delete' ? 'approve' : 'deny' )
			);

			expect( host.sites.delete ).toHaveBeenCalledTimes( 1 );
			expect( host.sites.wpCli ).not.toHaveBeenCalled();
			expect( text( results[ 1 ] ) ).toMatch( /^Not run: the user declined this action/ );
			expect( requested.map( ( request ) => request.toolCallId ).sort() ).toEqual( [
				'call-0',
				'call-1',
			] );
			expect( settled.sort() ).toEqual( [
				[ 'call-0', 'approve' ],
				[ 'call-1', 'deny' ],
			] );
			expect( entries.sort() ).toEqual( [
				'studio.approval_decision',
				'studio.approval_decision',
				'studio.approval_request',
				'studio.approval_request',
			] );
		} );

		it( 'runs an action only on an explicit yes', async () => {
			const { results, settled } = await runCalls( [ deleteSite ], ( request, turn ) =>
				turn.decide( request.toolCallId, 'yes' as never )
			);

			expect( host.sites.delete ).not.toHaveBeenCalled();
			expect( text( results[ 0 ] ) ).toMatch( /^Not run: the user declined/ );
			expect( settled ).toEqual( [ [ 'call-0', 'deny' ] ] );
		} );

		it( 'runs the turn’s other pending calls of a tool the user always allows, and stores it', async () => {
			const deletePreview = ( host: string ): Call => [ 'preview_delete', { host } ];
			const announced: string[] = [];
			const { settled } = await runCalls(
				[ deletePreview( 'a.wp.build' ), deletePreview( 'b.wp.build' ) ],
				( request, turn ) => {
					announced.push( request.toolCallId );
					// Once both wait, as when the user answers the first of two cards.
					if ( announced.length === 2 ) {
						turn.decide( announced[ 0 ], 'always' );
					}
				}
			);

			expect( host.previews.delete ).toHaveBeenCalledTimes( 2 );
			expect( settled ).toEqual( [
				[ announced[ 0 ], 'always' ],
				[ announced[ 1 ], 'approve' ],
			] );
			expect( await readAlwaysAllowedTools() ).toEqual( [ 'preview_delete' ] );
		} );

		it( 'never lets “Always allow” stop site deletions asking', async () => {
			const { settled } = await runCalls( [ deleteSite, deleteSite ], ( request, turn ) => {
				if ( request.toolCallId === 'call-0' ) {
					turn.decide( request.toolCallId, 'always' );
				} else {
					setTimeout( () => turn.decide( request.toolCallId, 'deny' ), 10 );
				}
			} );

			expect( settled ).toEqual( [
				[ 'call-0', 'approve' ],
				[ 'call-1', 'deny' ],
			] );
			expect( await readAlwaysAllowedTools() ).toEqual( [] );
		} );

		describe( 'deleting a whole WordPress.com site', () => {
			const deleteLiveSite: Call = [
				'wpcom_request',
				{ siteId: 123, method: 'POST', path: '/delete', apiNamespace: '' },
			];
			const deactivatePlugin: Call = [
				'wpcom_request',
				{
					siteId: 123,
					method: 'POST',
					path: '/plugins/akismet',
					body: { active: false },
					apiNamespace: '',
				},
			];
			const sent = ( path: string ) =>
				vi.mocked( host.wpcom.request ).mock.calls.filter( ( call ) => call[ 1 ] === path );

			it( 'asks even when the user always allows live site changes', async () => {
				await setToolAlwaysAllowed( 'wpcom_request', true );

				const { results } = await runCalls( [ deleteLiveSite ] );

				expect( text( results[ 0 ] ) ).toMatch( /^Not run: .*no one is here to give it/ );
				expect( sent( '/sites/123/delete' ) ).toEqual( [] );
			} );

			it( 'keeps asking when the user always allows another live change pending beside it', async () => {
				const announced: ApprovalRequest[] = [];
				const { settled } = await runCalls(
					[ deactivatePlugin, deleteLiveSite ],
					( request, turn ) => {
						announced.push( request );
						if ( announced.length === 2 ) {
							const plugin = announced.find( ( { canAlwaysAllow } ) => canAlwaysAllow )!;
							const site = announced.find( ( { canAlwaysAllow } ) => ! canAlwaysAllow )!;
							turn.decide( plugin.toolCallId, 'always' );
							// Once the plugin change is sent, "Always allow" has settled what it settles.
							void vi
								.waitFor( () => expect( sent( '/sites/123/plugins/akismet' ) ).toHaveLength( 1 ) )
								.then( () => turn.decide( site.toolCallId, 'deny' ) );
						}
					}
				);

				expect( settled ).toEqual( [
					[ 'call-0', 'always' ],
					[ 'call-1', 'deny' ],
				] );
				expect( sent( '/sites/123/plugins/akismet' ) ).toHaveLength( 1 );
				expect( sent( '/sites/123/delete' ) ).toEqual( [] );
			} );
		} );

		it( 'runs a tool the user always allows without asking, until they set it back to ask', async () => {
			const push: Call = [ 'site_push', { nameOrPath: 'My Site', remoteSite: 'wpcom:111' } ];
			await setToolAlwaysAllowed( 'site_push', true );
			// A stored site deletion is never honored.
			await setToolAlwaysAllowed( 'site_delete', true );

			const allowed = await runCalls( [ push, deleteSite ] );
			await setToolAlwaysAllowed( 'site_push', false );
			const asking = await runCalls( [ push ] );

			expect( host.sync.push ).toHaveBeenCalledTimes( 1 );
			expect( text( allowed.results[ 1 ] ) ).toMatch( /^Not run: / );
			expect( text( asking.results[ 0 ] ) ).toMatch( /^Not run: / );
		} );

		it( 'denies a call that reaches its request after the turn stopped', async () => {
			let resolveSite: () => void = () => {};
			vi.mocked( host.sites.resolve ).mockImplementationOnce(
				() => new Promise( ( resolve ) => ( resolveSite = () => resolve( fakeSite ) ) )
			);
			const requested: string[] = [];
			const session = newSession();
			let results: Array< { content: Array< { text: string } > } > = [];
			mocks.onPrompt = async ( fake ) => {
				const tool = ( ( fake.options.customTools ?? [] ) as unknown as RuntimeTool[] ).find(
					( candidate ) => candidate.name === 'site_delete'
				)!;
				const call = tool.execute( 'call-0', { nameOrPath: 'My Site' } );
				await turn.interrupt();
				resolveSite();
				results = [ await call ];
			};
			const turn: StudioAgentTurnHandle = agent.runTurn( {
				prompt: 'go',
				ai: await connect( 'fast' ),
				session,
				onEvent: () => {},
				approvals: {
					requested: ( request ) => requested.push( request.toolCallId ),
					settled: () => {},
				},
			} );
			await turn.result;

			expect( requested ).toEqual( [] );
			expect( host.sites.delete ).not.toHaveBeenCalled();
			expect( text( results[ 0 ] ) ).toMatch( /^Not run: the user declined/ );
		} );

		it( 'denies a call waiting for “Always allow” to be stored when the turn stops', async () => {
			let release: () => void = () => {};
			mocks.holdStore = new Promise( ( resolve ) => ( release = resolve ) );
			let firstAsked: () => void = () => {};
			const asked = new Promise< void >( ( resolve ) => ( firstAsked = resolve ) );
			let results: Array< { content: Array< { text: string } > } > = [];
			mocks.onPrompt = async ( fake ) => {
				const tool = ( ( fake.options.customTools ?? [] ) as unknown as RuntimeTool[] ).find(
					( candidate ) => candidate.name === 'preview_delete'
				)!;
				const first = tool.execute( 'call-0', { host: 'a.wp.build' } );
				await asked;
				turn.decide( 'call-0', 'always' );
				const second = tool.execute( 'call-1', { host: 'b.wp.build' } );
				// Once the second call has read the preference, it waits on the choice being stored.
				await vi.waitFor( () =>
					expect( vi.mocked( readAlwaysAllowedTools ).mock.results ).toHaveLength( 2 )
				);
				await vi.mocked( readAlwaysAllowedTools ).mock.results[ 1 ].value;
				await Promise.resolve();
				await turn.interrupt();
				release();
				results = await Promise.all( [ first, second ] );
			};
			const turn: StudioAgentTurnHandle = agent.runTurn( {
				prompt: 'go',
				ai: await connect( 'fast' ),
				session: newSession(),
				onEvent: () => {},
				approvals: { requested: () => firstAsked(), settled: () => {} },
			} );
			await turn.result;
			mocks.holdStore = null;

			expect( host.previews.delete ).not.toHaveBeenCalled();
			expect( results.map( text ) ).toEqual( [
				expect.stringMatching( /^Not run: the user declined/ ),
				expect.stringMatching( /^Not run: the user declined/ ),
			] );
		} );

		it( 'denies every pending request when the turn stops', async () => {
			let waiting = 0;
			const { results, settled } = await runCalls(
				[ deleteSite, deleteSite ],
				( _request, turn ) => {
					waiting += 1;
					if ( waiting === 2 ) {
						void turn.interrupt();
					}
				}
			);

			expect( host.sites.delete ).not.toHaveBeenCalled();
			expect( settled.sort() ).toEqual( [
				[ 'call-0', 'deny' ],
				[ 'call-1', 'deny' ],
			] );
			expect( results.map( text ) ).toEqual( [
				expect.stringMatching( /^Not run: the user declined/ ),
				expect.stringMatching( /^Not run: the user declined/ ),
			] );
		} );
	} );
} );
