import { __ } from '@wordpress/i18n';

/**
 * The approval a destructive tool asks for before it acts: the request every
 * surface shows, word for word, and the decisions it takes. A request is named
 * by the id of the tool call it gates, which asks at most once.
 */

export interface ApprovalRequest {
	toolCallId: string;
	toolName: string;
	// The question, such as Delete site “My Fresh Website”?, translated where it was built.
	title: string;
	// One or two sentences saying what the action will do.
	consequences: string[];
	// Whether the request offers "Always allow". Never for deleting a site.
	canAlwaysAllow: boolean;
	// The row a decided request leaves, such as "Site deletion approved".
	approvedLabel: string;
	deniedLabel: string;
}

export type ApprovalDecision = 'approve' | 'always' | 'deny';

// The answers a request offers, in the order they show.
export function getApprovalAnswers(
	request: Pick< ApprovalRequest, 'canAlwaysAllow' >
): Array< { decision: ApprovalDecision; label: string } > {
	return [
		{ decision: 'approve', label: __( 'Yes, go ahead' ) },
		...( request.canAlwaysAllow
			? [ { decision: 'always' as const, label: __( 'Always allow' ) } ]
			: [] ),
		{ decision: 'deny', label: __( 'No, stop' ) },
	];
}

// The row of a request whose agent ended before it was answered.
export const getExpiredApprovalLabel = () => __( 'Permission request expired' );

// The tools whose requests offer "Always allow", as Settings and `/permissions` list them.
// Deleting a site always asks, so it is not among them.
export function getAlwaysAllowableTools(): Array< { toolName: string; label: string } > {
	return [
		{ toolName: 'preview_delete', label: __( 'Delete preview sites' ) },
		{ toolName: 'site_push', label: __( 'Push sites' ) },
		{ toolName: 'site_pull', label: __( 'Pull sites' ) },
		{ toolName: 'site_import', label: __( 'Import backups into sites' ) },
		{ toolName: 'wp_cli', label: __( 'Destructive WP-CLI commands' ) },
		{ toolName: 'wpcom_request', label: __( 'Destructive changes to live WordPress.com sites' ) },
	];
}
