# What a `post delete` without `--force` runs against, and how WordPress can refuse to delete for good (read 2026-11-27)

Excerpts copied from the WP-CLI that Studio bundles (`wp-files/wp-cli/wp-cli.phar`, WP-CLI 2.12.0) and
the WordPress in `wp-files/latest/wordpress`, neither tracked in git, so a later download could change
them.

## Which WordPress a command changes

`vendor/wp-cli/wp-cli/php/config-spec.php:10-14`: `--url` is a global option, and on a multisite network
it picks the site.

```php
'url'               => [
	'runtime' => '=<url>',
	'file'    => '<url>',
	'desc'    => 'Pretend request came from given URL. In multisite, this argument is how the target site is specified.',
],
```

Studio creates multisite sites: `apps/cli/commands/site/create.ts:271-274` at `41b5483cd` handles a
Blueprint's `enableMultisite` step, asking for a custom domain.

## Where `wp_delete_post` deletes for good

`wp-includes/post.php:3851-3874`: a post or page not in the trash, on a site that keeps a trash, goes to
`wp_trash_post` and returns. Only past that branch does WordPress apply `pre_delete_post`, and any value
other than null stops the deletion.

```php
if ( ! $force_delete
	&& ( 'post' === $post->post_type || 'page' === $post->post_type )
	&& 'trash' !== get_post_status( $post_id ) && EMPTY_TRASH_DAYS
) {
	return wp_trash_post( $post_id );
}

if ( 'attachment' === $post->post_type ) {
	return wp_delete_attachment( $post_id, $force_delete );
}
...
$check = apply_filters( 'pre_delete_post', null, $post, $force_delete );
if ( null !== $check ) {
	return $check;
}
```

`wp-includes/post.php:4084-4087`: `wp_trash_post` deletes for good only when the site keeps no trash, a
case the branch above never sends it.

```php
function wp_trash_post( $post_id = 0 ) {
	if ( ! EMPTY_TRASH_DAYS ) {
		return wp_delete_post( $post_id, true );
	}
```

`vendor/wp-cli/entity-command/src/Post_Command.php:507-518` (in
`post-delete-repeated-and-padded-ids.md`): without `--force`, WP-CLI refuses every post type but posts
and pages before it calls `wp_delete_post`, attachments included, and reports a `false` from it as
"Failed deleting post N.".

## Adding a hook from the command line

`vendor/wp-cli/wp-cli/php/config-spec.php:68-74`: `--exec` runs PHP code before the command.

```php
'exec'              => [
	'runtime'  => '=<php-code>',
	'file'     => '<php-code>',
	'desc'     => 'Execute PHP code before running the command (may be used more than once).',
	'multiple' => true,
	'default'  => [],
],
```

`vendor/wp-cli/wp-cli/php/class-wp-cli.php:363-380`: `WP_CLI::add_wp_hook` registers a WordPress filter
before WordPress has loaded, by writing it into `$wp_filter`.

```php
public static function add_wp_hook( $tag, $function_to_add, $priority = 10, $accepted_args = 1 ) {
	global $wp_filter, $merged_filters;

	if ( function_exists( 'add_filter' ) ) {
		add_filter( $tag, $function_to_add, $priority, $accepted_args );
	} else {
		$idx = self::wp_hook_build_unique_id( $tag, $function_to_add, $priority );
		$wp_filter[ $tag ][ $priority ][ $idx ] = [
			'function'      => $function_to_add,
			'accepted_args' => $accepted_args,
		];
		unset( $merged_filters[ $tag ] );
	}

	return true;
}
```

## An option `eval` doesn't take

`vendor/wp-cli/eval-command/src/Eval_Command.php:13-19`: `eval` takes the code and `--skip-wordpress`
alone, beside WP-CLI's global options. Run with the bundled WP-CLI and the local PHP, in an empty folder
(`--skip-wordpress` so no WordPress is needed):

```
$ php wp-cli.phar eval 'echo 1;' --skip-wordpress --defer-term-counting
Error: Parameter errors:
 unknown --defer-term-counting parameter
exit 1

$ php wp-cli.phar eval 'echo 1;' --skip-wordpress --quiet
1 exit 0
```
