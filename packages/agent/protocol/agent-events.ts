import type { ApprovalRequest } from '@studio/agent/protocol/approvals';
import type { JsonEvent } from '@studio/agent/protocol/json-events';

export type AgentEvent =
	| JsonEvent
	| { type: 'run.started'; timestamp: string }
	| { type: 'run.interrupting'; timestamp: string }
	| { type: 'run.exited'; timestamp: string; status: 'success' | 'error'; code: number | null }
	| { type: 'run.interrupted'; timestamp: string };

export interface AgentRunEvent {
	runId: string;
	sessionId: string;
	event: AgentEvent;
}

export interface ActiveAgentRun {
	runId: string;
	sessionId: string;
	startedAt: number;
	phase: 'running' | 'interrupting';
	pendingQuestions?: Extract< JsonEvent, { type: 'question.asked' } >[ 'questions' ];
	// The approval requests the run waits on, oldest first. Absent from older servers.
	pendingApprovals?: ApprovalRequest[];
}
