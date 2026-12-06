'use strict';

const tree = {
  "path": "./test/test_data",
  "name": "test_data",
  "type": "directory",
  "children": [
    {
      "path": "test/test_data/file_a.txt",
      "name": "file_a.txt",
      "type": "file",
      "extension": ".txt"
    },
    {
      "path": "test/test_data/file_b.txt",
      "name": "file_b.txt",
      "type": "file",
      "extension": ".txt"
    },
    {
      "path": "test/test_data/some_dir",
      "name": "some_dir",
      "type": "directory",
    },
    {
      "path": "test/test_data/some_dir_2",
      "name": "some_dir_2",
      "type": "directory",
    }
  ]
}

module.exports = tree;
