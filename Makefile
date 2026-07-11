.PHONY: package clean

VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null | sed 's/^v//' || echo "0.0.0-dev")
ifeq ($(VERSION),)
VERSION := 0.0.0-dev
endif


# package assembles all distributable files under ./dist/kurs, then packs them
# into ./dist/kurs.mcpb.  The source tree is never modified.
package: clean
	mkdir -p dist/kurs/assets dist/kurs/server
	cp assets/icon.png dist/kurs/assets/
	cp LICENSE        dist/kurs/
	cp README.md      dist/kurs/
	jq --arg ver "$(VERSION)" '.version = $$ver' \
	  manifest.json > dist/kurs/manifest.json
	jq --arg ver "$(VERSION)" '{name: .name, version: $$ver, type: .type}' \
	  package.json > dist/kurs/package.json
	./node_modules/.bin/esbuild src/index.js \
		--bundle \
		--platform=node \
		--format=esm \
		--define:PACKAGE_VERSION='"$(VERSION)"' \
		--outfile=dist/kurs/server/index.js
	npx --yes @anthropic-ai/mcpb pack ./dist/kurs ./dist/kurs-v$(VERSION).mcpb

clean:
	rm -rf dist/
