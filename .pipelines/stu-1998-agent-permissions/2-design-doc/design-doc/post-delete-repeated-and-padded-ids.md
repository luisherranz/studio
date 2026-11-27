# `post delete` with a repeated or zero-padded ID (read 2026-11-27)

Excerpts copied from the WP-CLI that Studio bundles (`wp-files/wp-cli/wp-cli.phar`, WP-CLI 2.12.0,
not tracked in git, so a later download could change it).

## A post named twice

`vendor/wp-cli/entity-command/src/WP_CLI/CommandWithDBObject.php:116-133`: `post delete` runs its
callback once per argument, in order, repeated arguments included.

```php
protected function _delete( $args, $assoc_args, $callback ) {
	...
	foreach ( $args as $obj_id ) {
		$result = $callback( $obj_id, $assoc_args );
		$status = $this->success_or_failure( $result );
	}
	...
}
```

`vendor/wp-cli/entity-command/src/Post_Command.php:503-523`: each run calls `wp_delete_post`, which
trashes a published post and deletes a post already in the trash for good. The second run for the
same ID finds it in the trash.

```php
protected function delete_callback( $post_id, $assoc_args ) {
	$status    = get_post_status( $post_id );
	$post_type = get_post_type( $post_id );
	...
	if ( ! wp_delete_post( $post_id, $assoc_args['force'] ) ) {
		return [ 'error', "Failed deleting post {$post_id}." ];
	}

	$action = $assoc_args['force'] || 'trash' === $status || 'revision' === $post_type ? 'Deleted' : 'Trashed';
	...
}
```

## An ID with a leading zero

WP-CLI hands the argument to WordPress as a string, and WordPress casts it to an integer
(`wp-files/latest/wordpress/wp-includes/class-wp-post.php:278-281`, also untracked):

```php
public static function get_instance( $post_id ) {
	global $wpdb;

	$post_id = (int) $post_id;
```

Casting the string reads it as a decimal number, while PHP reads the same digits written into code as
an octal literal (`php -r 'var_dump(015); var_dump((int)"015");'` with the local PHP):

```
int(13)
int(15)
```
