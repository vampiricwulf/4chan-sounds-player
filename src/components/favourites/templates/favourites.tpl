`<div class="${ns}-heading lined">
	${Player.favourites.tab !== 'favourites'
		? `<a class="${ns}-heading-action" @click.prevent='favourites.setTab("favourites")' href="#">Favourites (${Player.favourites.library.favourites.length})</a>`
		: `<span>Favourites (${Player.favourites.library.favourites.length})</span>`}
	|
	${Player.favourites.tab !== 'recent'
		? `<a class="${ns}-heading-action" @click.prevent='favourites.setTab("recent")' href="#">Recently played (${Player.favourites.library.recent.length})</a>`
		: `<span>Recently played (${Player.favourites.library.recent.length})</span>`}
</div>
<div class="${ns}-favourites-actions">
	<a class="${ns}-heading-action" @click.prevent="favourites.export" href="#">Export</a>
	-
	<a class="${ns}-heading-action" @click.prevent="favourites.import" href="#">Import</a>
	${Player.favourites.tab === 'recent'
		? `- <a class="${ns}-heading-action" @click.prevent="favourites.clearHistory" href="#">Clear history</a>`
		: ''}
</div>
${Player.favourites.entries(Player.favourites.tab).length
	? `<table><tbody class="${ns}-favourites-body">${Player.favourites.listTemplate({ tab: Player.favourites.tab })}</tbody></table>`
	: `<div class="${ns}-favourites-empty">${Player.favourites.tab === 'recent'
		? 'Sounds you play show up here.'
		: 'Star a sound from its menu or the ★ button to keep it here.'}</div>`}`
