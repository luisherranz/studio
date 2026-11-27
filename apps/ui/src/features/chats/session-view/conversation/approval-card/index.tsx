import {
	getApprovalAnswers,
	type ApprovalDecision,
	type ApprovalRequest,
} from '@studio/agent/protocol/approvals';
import { Button } from '@studio/ds';
import { useReducedMotion } from '@studio/ds/hooks';
import { memo, useEffect, useId, useRef } from 'react';
import { scrollElementIntoViewIfNeeded } from '@/features/chats/session-view/conversation/agent-question/scroll-into-view';
import styles from './style.module.css';

/**
 * A request for approval, in place of the action it asks about. It takes focus as a whole, so a
 * screen reader reads the question and its consequences together and Enter approves nothing until
 * the user moves to an answer. Escape answers "No, stop". It is not modal: the conversation stays
 * scrollable and the rest of the app usable while it waits.
 */
export const ApprovalCard = memo( function ApprovalCard( {
	request,
	onDecide,
}: {
	request: ApprovalRequest;
	onDecide: ( decision: ApprovalDecision ) => void;
} ) {
	const ref = useRef< HTMLDivElement >( null );
	const titleId = useId();
	const consequencesId = useId();
	const prefersReducedMotion = useReducedMotion();

	useEffect( () => {
		const frame = window.requestAnimationFrame( () => {
			const element = ref.current;
			if ( element ) {
				scrollElementIntoViewIfNeeded( element, prefersReducedMotion );
				element.focus( { preventScroll: true } );
			}
		} );
		return () => window.cancelAnimationFrame( frame );
		// Once per request: a re-render must not pull focus back from the answers.
	}, [ request.toolCallId, prefersReducedMotion ] );

	return (
		<div
			ref={ ref }
			role="group"
			tabIndex={ -1 }
			aria-labelledby={ titleId }
			aria-describedby={ consequencesId }
			className={ styles.card }
			onKeyDown={ ( event ) => {
				if ( event.key === 'Escape' ) {
					event.preventDefault();
					event.stopPropagation();
					onDecide( 'deny' );
				}
			} }
		>
			<p id={ titleId } className={ styles.title }>
				{ request.title }
			</p>
			<div id={ consequencesId } className={ styles.consequences }>
				{ request.consequences.map( ( sentence ) => (
					<p key={ sentence }>{ sentence }</p>
				) ) }
			</div>
			<div className={ styles.actions }>
				{ getApprovalAnswers( request ).map( ( { decision, label } ) => (
					<Button
						key={ decision }
						size="sm"
						variant={
							decision === 'approve' ? 'destructive' : decision === 'always' ? 'outline' : 'ghost'
						}
						className={ decision === 'always' ? styles.alwaysAllow : undefined }
						onClick={ () => onDecide( decision ) }
					>
						{ label }
					</Button>
				) ) }
			</div>
		</div>
	);
} );
