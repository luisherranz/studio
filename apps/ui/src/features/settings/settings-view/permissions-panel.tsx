import { getAlwaysAllowableTools } from '@studio/agent/protocol/approvals';
import { __ } from '@wordpress/i18n';
import { useState } from 'react';
import { useConnector } from '@/data/core';
import { useSaveUserPreferences, useUserPreferences } from '@/data/queries/use-user-preferences';
import { SettingsGroup, SettingsLoadState, SettingsRow, SettingsSelect } from './rows';
import styles from './style.module.css';

/**
 * Which of the agent's risky actions ask for approval, kept in the user preferences that a request's
 * "Always allow" and the terminal's `/permissions` change too.
 */
export function PermissionsPanel() {
	const connector = useConnector();
	const { data, isError, refetch } = useUserPreferences();
	const save = useSaveUserPreferences();
	const [ readFailed, setReadFailed ] = useState( false );
	if ( ! data ) {
		return <SettingsLoadState loadFailed={ isError } onRetry={ () => void refetch() } />;
	}
	const allowed = data.alwaysAllowedTools ?? [];
	const options = [
		{ value: 'ask' as const, label: __( 'Ask' ) },
		{ value: 'always' as const, label: __( 'Always allow' ) },
	];
	return (
		<div className={ styles.preferencesPanel }>
			{ save.isError || readFailed ? (
				<div className={ styles.errorMessage }>
					{ __( 'An error occurred while saving settings. Please try again.' ) }
				</div>
			) : null }
			<SettingsGroup
				title={ __( 'Agent permissions' ) }
				settingId="agent-permissions"
				description={ __(
					'Risky agent actions ask for your approval before running. Deleting a site always asks and cannot be changed here.'
				) }
			>
				{ getAlwaysAllowableTools().map( ( { toolName, label } ) => (
					<SettingsRow key={ toolName } title={ label }>
						<SettingsSelect
							label={ label }
							value={ allowed.includes( toolName ) ? 'always' : 'ask' }
							options={ options }
							onChange={ ( value ) =>
								// The list as stored now: a request's "Always allow" or `/permissions` may
								// have changed it while Settings stayed open, without a refetch. When it
								// can't be read, nothing is written, so a stale list can't restore a revoked tool.
								void connector.getUserPreferences().then(
									( stored ) => {
										setReadFailed( false );
										const others = ( stored.alwaysAllowedTools ?? [] ).filter(
											( name ) => name !== toolName
										);
										save.mutate( {
											alwaysAllowedTools: value === 'always' ? [ ...others, toolName ] : others,
										} );
									},
									() => setReadFailed( true )
								)
							}
						/>
					</SettingsRow>
				) ) }
			</SettingsGroup>
		</div>
	);
}
