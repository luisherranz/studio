import { getAlwaysAllowableTools } from '@studio/agent/protocol/approvals';
import { __ } from '@wordpress/i18n';
import { useSaveUserPreferences, useUserPreferences } from '@/data/queries/use-user-preferences';
import { SettingsGroup, SettingsLoadState, SettingsRow, SettingsSelect } from './rows';
import styles from './style.module.css';

/**
 * Which of the agent's risky actions ask for approval, kept in the user preferences that a request's
 * "Always allow" and the terminal's `/permissions` change too.
 */
export function PermissionsPanel() {
	const { data, isError, refetch } = useUserPreferences();
	const save = useSaveUserPreferences();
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
			{ save.isError ? (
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
							onChange={ ( value ) => {
								const others = allowed.filter( ( name ) => name !== toolName );
								save.mutate( {
									alwaysAllowedTools: value === 'always' ? [ ...others, toolName ] : others,
								} );
							} }
						/>
					</SettingsRow>
				) ) }
			</SettingsGroup>
		</div>
	);
}
