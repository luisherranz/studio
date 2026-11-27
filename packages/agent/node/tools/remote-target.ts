import { getRemoteSites } from '@studio/common/lib/remote-sites';
import { getProvider, parseRemoteSite, type SitesProviderId } from '@studio/providers';
import { wpcomEnvironment } from '@studio/providers/wpcom';
import { __, sprintf } from '@wordpress/i18n';
import type { HostSite, StudioAgentHost } from '@studio/agent/node/host';

// The remote site a push or pull targets, as its approval request names it.
interface RemoteTarget {
	provider: SitesProviderId;
	name: string;
	// Set for WordPress.com and Pressable sites whose environment is known.
	environment?: ReturnType< typeof wpcomEnvironment >;
}

const hostOf = ( value: string ) => value.replace( /^https?:\/\//, '' ).replace( /\/+$/, '' );

/**
 * Names the remote site `remoteSite` points at from the local site's stored connections. A
 * WordPress.com site Studio has no record of is looked up on WordPress.com; when that fails, the
 * target is named as the call named it.
 */
export async function findRemoteTarget(
	host: StudioAgentHost,
	site: HostSite,
	remoteSite: string
): Promise< RemoteTarget > {
	const { provider, identifier = remoteSite } = parseRemoteSite( remoteSite );
	const stored = await getRemoteSites( provider, site.id ).catch( () => [] );
	const connection = stored.find(
		( remote ) =>
			String( remote.id ) === identifier || hostOf( remote.url ) === hostOf( identifier )
	);
	if ( connection ) {
		return {
			provider,
			name: connection.name,
			environment: 'isStaging' in connection ? wpcomEnvironment( connection ) : undefined,
		};
	}
	if ( provider === 'wpcom' ) {
		const found = ( await host.wpcom
			.request( 'GET', `/sites/${ encodeURIComponent( hostOf( identifier ) ) }`, {
				fields: 'name,is_wpcom_staging_site,hosting_provider_guess,environment_type',
			} )
			.catch( () => undefined ) ) as
			| {
					name?: unknown;
					is_wpcom_staging_site?: unknown;
					hosting_provider_guess?: unknown;
					environment_type?: unknown;
			  }
			| undefined;
		if ( typeof found?.name === 'string' && found.name ) {
			const isStaging = found.is_wpcom_staging_site;
			return {
				provider,
				name: found.name,
				environment:
					typeof isStaging === 'boolean'
						? wpcomEnvironment( {
								isStaging,
								isPressable: found.hosting_provider_guess === 'pressable',
								environmentType:
									typeof found.environment_type === 'string' ? found.environment_type : null,
						  } )
						: undefined,
			};
		}
	}
	return { provider, name: identifier };
}

// The remote site with its environment, such as “My Site” (production).
export function formatRemoteTarget( target: RemoteTarget ): string {
	if ( target.environment === 'staging' ) {
		/* translators: %s: name of a remote site */
		return sprintf( __( '“%s” (staging)' ), target.name );
	}
	if ( target.environment === 'development' ) {
		/* translators: %s: name of a remote site */
		return sprintf( __( '“%s” (development)' ), target.name );
	}
	if ( target.environment === 'production' ) {
		/* translators: %s: name of a remote site */
		return sprintf( __( '“%s” (production)' ), target.name );
	}
	/* translators: %s: name of a remote site */
	return sprintf( __( '“%s”' ), target.name );
}

export const getProviderLabel = ( target: RemoteTarget ) => getProvider( target.provider ).label;
