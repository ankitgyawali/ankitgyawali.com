#!/bin/sh -e
cd jekyll/blog
JEKYLL_ENV=production bundle exec jekyll build -d ../../docs/blog
