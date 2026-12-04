require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ExpoCollectionList'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author']
  s.homepage       = package['homepage']
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/intergalacticspacehighway/expo-collection-list' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
  # Only the Objective-C interface is public. Swift reads it through the module's umbrella header.
  s.public_header_files = "ECLCollectionListController.h"

  # React Native headers for the synchronous event path (`EventEmitter::experimental_flushSync`).
  install_modules_dependencies(s)
end
