# Deletions that skip the trash or the `DELETE` method (read 2026-11-27)

Excerpts copied from files this worktree downloads but does not track (`wp-files/` holds the
bundled WordPress and WP-CLI), and from WordPress.com's API reference, so a later download or doc
change can't change what the spec cites.

## WP-CLI `post delete` without `--force`

The bundled WP-CLI (`wp-files/wp-cli/wp-cli.phar`, `Post_Command::delete_callback`, around byte line
137335) refuses any post type but `post` and `page` without `--force`, then calls
`wp_delete_post( $post_id, $assoc_args['force'] )`, and reports "Deleted" for a post that was in the
trash:

```php
if ( ! $assoc_args['force']
	&& ( 'post' !== $post_type && 'page' !== $post_type ) ) {
	return [ 'error', "Posts of type '{$post_type}' do not support being sent to trash. ..." ];
}
if ( ! wp_delete_post( $post_id, $assoc_args['force'] ) ) { ... }
$action = $assoc_args['force'] || 'trash' === $status || 'revision' === $post_type ? 'Deleted' : 'Trashed';
```

WordPress (`wp-files/latest/wordpress/wp-includes/post.php:3851-3856`) trashes only a post that is
not in the trash yet, and only when `EMPTY_TRASH_DAYS` is not 0; otherwise it deletes it for good:

```php
if ( ! $force_delete
	&& ( 'post' === $post->post_type || 'page' === $post->post_type )
	&& 'trash' !== get_post_status( $post_id ) && EMPTY_TRASH_DAYS
) {
	return wp_trash_post( $post_id );
}
```

`EMPTY_TRASH_DAYS` defaults to 30 unless the site defines it
(`wp-files/latest/wordpress/wp-includes/default-constants.php:387-388`).

## A `DELETE` sent another way

WordPress's REST server takes the method from `_method` in the query
(`wp-files/latest/wordpress/wp-includes/rest-api/class-wp-rest-server.php:384-391`):

```php
if ( isset( $_GET['_method'] ) ) {
	$request->set_method( $_GET['_method'] );
}
```

WordPress.com's v1.1 API deletes through `POST …/delete`. Its reference for
`POST /sites/$site/media/$media_ID/delete`
(https://developer.wordpress.com/docs/api/1.1/post/sites/%24site/media/%24media_ID/delete/) reads:
"Delete a piece of media. Note: Media is deleted and not trashed." Method: POST.
