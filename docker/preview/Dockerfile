# local preview only, mirrors the shared Apache + PHP host closely enough
# that .htaccess rules and js/config.php behave as they do live
FROM php:8.3-apache

RUN a2enmod rewrite headers \
    && mkdir -p /srv/site/releases \
    && sed -i 's#DocumentRoot /var/www/html#DocumentRoot /srv/site/current#' /etc/apache2/sites-available/000-default.conf

COPY preview.conf /etc/apache2/conf-available/preview.conf
COPY sync-release.sh /usr/local/bin/sync-release
COPY php-preview.ini /usr/local/etc/php/conf.d/zz-preview.ini
RUN a2enconf preview && chmod +x /usr/local/bin/sync-release

# don't open the port until run.sh has copied the first build in, otherwise
# Playwright's webServer sees a 403 from the empty docroot and calls it ready
CMD ["sh", "-c", "trap 'exit 0' TERM INT; while [ ! -e /srv/site/current ]; do sleep 0.2; done; exec apache2-foreground"]
