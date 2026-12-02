# SPDX-License-Identifier: GPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 callisto-rpg

UUID        := Epictetus@Callisto-RPG
SCHEMA      := org.gnome.shell.extensions.epictetus.gschema.xml
BUILD_DIR   := build/$(UUID)
DIST_DIR    := dist
INSTALL_DIR := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)
# Directories under src/ besides the default files (extension.js, prefs.js,
# metadata.json, stylesheet.css). Add new top-level source dirs here.
EXTRA_DIRS  := core features icons prefs
# Non-code files shipped in the extension.
EXTRA_FILES := CREDITS.md
DEVKIT      := /usr/libexec/mutter-devkit
MUTTER_LIBS := /usr/lib/x86_64-linux-gnu/mutter-18
ZIP         := $(DIST_DIR)/$(UUID).shell-extension.zip

# Adds the extension to org.gnome.shell enabled-extensions without going
# through the running shell. Needed right after a first install on Wayland,
# where the running shell does not know the extension until the next login.
define ENABLE_IN_SETTINGS
gjs -c "const {Gio} = imports.gi; \
const s = new Gio.Settings({schema_id: 'org.gnome.shell'}); \
const l = s.get_strv('enabled-extensions'); \
if (!l.includes('$(UUID)')) s.set_strv('enabled-extensions', [...l, '$(UUID)']); \
Gio.Settings.sync();"
endef

.PHONY: all build install uninstall enable disable run-nested log prefs pack \
        lint format check test test-unit test-shell clean

all: build

build:
	rm -rf $(BUILD_DIR)
	mkdir -p $(BUILD_DIR)
	cp -r src/. $(BUILD_DIR)/
	cp $(EXTRA_FILES) $(BUILD_DIR)/
	glib-compile-schemas --strict $(BUILD_DIR)/schemas

install: build
	rm -rf $(INSTALL_DIR)
	mkdir -p $(INSTALL_DIR)
	cp -r $(BUILD_DIR)/. $(INSTALL_DIR)/
	@echo
	@echo "Installed to $(INSTALL_DIR)"
	@echo "Next: 'make enable', then log out and back in (Wayland cannot reload the shell)."
	@echo "Or test without logging out: 'make run-nested'."

uninstall:
	rm -rf $(INSTALL_DIR)

enable:
	@gnome-extensions enable $(UUID) 2>/dev/null \
	  || { $(ENABLE_IN_SETTINGS) && echo "Added $(UUID) to enabled-extensions; it loads at next login."; }

disable:
	gnome-extensions disable $(UUID)

run-nested: install
	@test -x $(DEVKIT) || { \
	  echo "mutter-devkit is not installed. Install it with:"; \
	  echo "    sudo apt install mutter-dev-bin"; \
	  exit 1; }
	@$(ENABLE_IN_SETTINGS)
	dbus-run-session -- gnome-shell --devkit --wayland

log:
	journalctl -f -o cat /usr/bin/gnome-shell | grep --line-buffered -i 'epictetus'

prefs:
	gnome-extensions prefs $(UUID)

pack: build
	mkdir -p $(DIST_DIR)
	gnome-extensions pack $(BUILD_DIR) --force --out-dir=$(DIST_DIR) \
	  --schema=schemas/$(SCHEMA) \
	  $(addprefix --extra-source=,$(EXTRA_DIRS) $(EXTRA_FILES))
	@echo "Contents of $(ZIP):"
	@unzip -l $(ZIP)

lint:
	npx eslint .

format:
	npx prettier --write .

check:
	npx eslint .
	npx prettier --check .

test: test-unit test-shell

# Pure-logic tests in plain gjs (Clutter comes from mutter's private libdir).
test-unit:
	@for t in tests/unit/*.test.js; do \
	  LD_LIBRARY_PATH=$(MUTTER_LIBS) GI_TYPELIB_PATH=$(MUTTER_LIBS) gjs -m $$t || exit 1; \
	done

# Runs tests/shell/*.js in a throwaway headless GNOME Shell with the packed
# extension installed (gnome-shell-test-tool uses its own XDG dirs). The shell
# starts with the settings in tests/shell/base.keyfile (the defaults the tests
# assume), then those in tests/shell/<name>.keyfile next to a test, if any
# (startup behaviour); preset.sh adds them. Fails on
# a failed assertion, on any JS error mentioning the extension, or on a second
# child added to an St.Bin (the bin then loses track of its own child).
test-shell: pack
	@mkdir -p build
	@for t in tests/shell/*.js; do \
	  echo "== $$t"; \
	  log=build/test-shell-$$(basename $$t .js).log; \
	  preset=$${t%.js}.keyfile; \
	  [ -f $$preset ] || preset=tests/shell/base.keyfile; \
	  dbus-run-session -- gnome-shell-test-tool --headless --extension $(ZIP) \
	    "--wrap=$(CURDIR)/tests/shell/preset.sh $(CURDIR)/$$preset" $$t > $$log 2>&1; status=$$?; \
	  grep -E 'EPICTETUS-TEST|Assertion failed|Timed out|to an StBin|Gjs-CRITICAL' $$log; \
	  if grep -q 'to an StBin' $$log \
	     || grep -q 'Gjs-CRITICAL' $$log \
	     || grep -B2 -A8 -E 'JS ERROR|JS WARNING|Script failed' $$log | grep -i -q epictetus \
	     || grep -q -E 'Script failed' $$log \
	     || ! grep -q 'EPICTETUS-TEST: ALL PASSED' $$log; then \
	    echo "FAILED (exit $$status), see $$log"; exit 1; \
	  fi; \
	done

clean:
	rm -rf build $(DIST_DIR)
