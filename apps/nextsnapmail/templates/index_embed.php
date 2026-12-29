<style id="app-boot-css"><?php echo $_['BaseAppBootCss']; ?>
/* Nextcloud colours until the theme applies */
#rl-app:has(> #rl-loading) { background-color: var(--color-main-background, #fff); color: var(--color-main-text, #222); }</style>
<style id="app-theme-style" data-name="<?php echo $_['BaseAppThemeName']; ?>" data-href="<?php echo $_['BaseAppThemeCssLink']; ?>"><?php echo $_['BaseAppThemeCss']; ?></style>
<div id="rl-app" data-admin="<?php echo $_['Admin']; ?>" spellcheck="false">
	<div id="rl-loading">
		<div id="rl-loading-desc"><?php echo $_['LoadingDescriptionEsc']; ?></div>
		<i class="icon-spinner"></i>
	</div>
	<div id="rl-loading-error" hidden="">An error occurred.<br>Please refresh the page and try again.</div>
	<div id="rl-content" hidden="">
		<div id="rl-left"></div>
		<div id="rl-right"></div>
	</div>
	<div id="rl-popups"></div>
	<?php echo $_['BaseTemplates']; ?>
</div>
<?php
$startup = !empty($_['StartupData']);
$nonce = $_['BaseAppBootScriptNonce'];
if ($startup) {
	echo '<script type="application/json" id="rl-startup-data">'.$_['StartupData'].'</script>';
}
echo '
	<script nonce="'.$nonce.'" type="text/javascript">'.$_['BaseAppBootScript'].$_['BaseLanguage'].'</script>
';
if ($startup) {
	// Neither async nor defer: the mailbox opens before the deferred scripts of Nextcloud
	echo '<link id="app-theme-link" rel="stylesheet" href="'.$_['BaseAppThemeCssLink'].'">';
	foreach ($_['StartupScripts'] as $script) {
		echo '<script nonce="'.$nonce.'" data-rl-startup="1" src="'.\htmlspecialchars($script, ENT_QUOTES).'"></script>';
	}
	echo '<script nonce="'.$nonce.'">window.rl && rl.open && rl.open()</script>';
}
