Player.favourites.rows(data.tab).map(({ entry, sound, playing }, i) => {
	const tab = data.tab === 'recent' ? 'recent' : 'favourites';
	const key = _.escAttr(entry.key, true);
	const from = Player.favourites.fromLink(sound.library);
	const starred = tab === 'favourites' || Player.favourites.isFavourite(sound);
	return `
	<tr
		class="${ns}-favourites-row ${playing ? 'playing' : ''} ${sound.disallow ? `${ns}-disallowed` : ''} ${sound.error ? `${ns}-dead` : ''}"
		${sound.disallow ? 'title="Blocked by Allowed Hosts or a filter."' : sound.error ? 'title="This sound failed to load."' : ''}
		@click='favourites.playEntry("${tab}", ${i})'
	>
		<td class="${ns}-favourites-thumb">
			<img src="${_.escAttr(Player.favourites.rowImage(entry))}" @error="favourites.thumbError" loading="lazy">
		</td>
		<td class="${ns}-favourites-title">
			<div class="${ns}-truncate-text" title="${_.escAttr(sound.title || sound.name)}">${_.escHTML(sound.title || sound.name || sound.filename || entry.key)}</div>
			${from ? `<a class="${ns}-favourites-from" href="${_.escAttr(from)}" target="_blank" rel="noopener" @click.stop="">/${_.escHTML(sound.library.board)}/${_.escHTML(sound.library.thread)}</a>` : ''}
		</td>
		<td class="${ns}-favourites-actions-cell">
			<a href="#" title="${starred ? 'Unfavourite' : 'Favourite'}" @click.stop.prevent='favourites.toggleEntry("${tab}", "${key}")'>${starred ? Icons.starFill : Icons.star}</a>
			<a href="#" title="Remove" @click.stop.prevent='favourites.remove("${tab}", "${key}")'>${Icons.trash}</a>
		</td>
	</tr>`;
}).join('')
